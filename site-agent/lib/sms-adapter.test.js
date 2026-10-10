import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SasuSyncSmsAdapter, DryRunSmsAdapter, formatPhoneNumber, isValidGhanaNumber, maskNumber, validateSenderId, createSmsAdapter } from './sms-adapter.js';

describe('SMS Adapter - Phone Number Formatting', () => {
  it('formats +233XXXXXXXXX to 233XXXXXXXXX', () => {
    expect(formatPhoneNumber('+233552148347')).toBe('233552148347');
  });

  it('formats 0XXXXXXXXX to 233XXXXXXXXX', () => {
    expect(formatPhoneNumber('0552148347')).toBe('233552148347');
  });

  it('keeps 233XXXXXXXXX as is', () => {
    expect(formatPhoneNumber('233552148347')).toBe('233552148347');
  });

  it('rejects invalid formats', () => {
    expect(formatPhoneNumber('+15551234567')).toBeNull();
    expect(formatPhoneNumber('055214834')).toBeNull(); // too short
    expect(formatPhoneNumber('23355214834')).toBeNull(); // too short
    expect(formatPhoneNumber('')).toBeNull();
    expect(formatPhoneNumber(null)).toBeNull();
  });

  it('validates Ghana numbers correctly', () => {
    expect(isValidGhanaNumber('233552148347')).toBe(true);
    expect(isValidGhanaNumber('23355214834')).toBe(false); // too short
    expect(isValidGhanaNumber('2335521483478')).toBe(false); // too long
    expect(isValidGhanaNumber('234552148347')).toBe(false); // wrong prefix
    expect(isValidGhanaNumber('abc')).toBe(false);
    expect(isValidGhanaNumber(null)).toBe(false);
  });

  it('masks numbers correctly', () => {
    expect(maskNumber('233552148347')).toBe('2335****8347');
    expect(maskNumber('23355214834')).toBe('invalid');
    expect(maskNumber(null)).toBe('invalid');
  });

  it('validates sender ID', () => {
    expect(validateSenderId('StrandBrand')).toEqual({ valid: true });
    expect(validateSenderId('A'.repeat(11))).toEqual({ valid: true });
    expect(validateSenderId('A'.repeat(12))).toEqual({ valid: false, reason: 'too long (max 11 chars)' });
    expect(validateSenderId('Strand@Brand')).toEqual({ valid: false, reason: 'non-alphanumeric' });
    expect(validateSenderId('')).toEqual({ valid: false, reason: 'missing' });
    expect(validateSenderId(null)).toEqual({ valid: false, reason: 'missing' });
  });
});

describe('SasuSyncSmsAdapter', () => {
  let adapter;
  let mockFetch;
  let originalFetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    mockFetch = vi.fn();
    global.fetch = mockFetch;

    adapter = new SasuSyncSmsAdapter({
      apiKey: 'test-api-key',
      senderId: 'StrandBrand',
      lowBalanceThreshold: 50,
      adminPhones: ['+233541988028'],
      emailAlertFn: vi.fn(),
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.clearAllMocks();
  });

  it('sends successfully and returns job_id and status', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({
        success: true,
        balance: { deducted: 1, remaining: 1649 },
        data: { recipients_count: 1, status: 'queued', task_id: 'job-123' },
        task_id: 'job-123',
      })),
    });

    const result = await adapter.send({ to: '+233552148347', message: 'Test message' });

    expect(result.success).toBe(true);
    expect(result.to).toBe('233552148347');
    expect(result.maskedTo).toBe('2335****8347');
    expect(result.jobId).toBe('job-123');
    expect(result.status).toBe('queued');
    expect(result.balanceRemaining).toBe(1649);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const call = mockFetch.mock.calls[0];
    expect(call[0]).toBe('https://sms.sasusync.com/api/v1/send');
    expect(call[1].method).toBe('POST');
    expect(call[1].headers['X-API-Key']).toBe('test-api-key');
    expect(JSON.parse(call[1].body)).toEqual({
      sender: 'StrandBrand',
      recipients: ['233552148347'],
      message: 'Test message',
    });
  });

  it('parses actual API response with task_id at top level', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({
        success: true,
        balance: { deducted: 1, remaining: 73906 },
        data: { recipients_count: 1, status: 'queued', task_id: '8580116b-c2e1-4a36-9dc6-9309b7d528e9', encoding: 'gsm', message_segments: 1, total_credits_used: 1 },
        task_id: '8580116b-c2e1-4a36-9dc6-9309b7d528e9',
        key_usage: { sms: 1 },
        charged: { amount: 0.02, currency: 'GHS' },
      })),
    });

    const result = await adapter.send({ to: '+233552148347', message: 'Test message' });

    expect(result.success).toBe(true);
    expect(result.jobId).toBe('8580116b-c2e1-4a36-9dc6-9309b7d528e9');
    expect(result.status).toBe('queued');
    expect(result.balanceRemaining).toBe(73906);
  });

  it('rejects when HTTP 2xx but success=false', async () => {
    const failResponse = {
      ok: true,
      text: () => Promise.resolve(JSON.stringify({
        success: false,
        error: 'Invalid sender ID',
      })),
    };
    mockFetch
      .mockResolvedValueOnce(failResponse)
      .mockResolvedValueOnce(failResponse)
      .mockResolvedValueOnce(failResponse);

    await expect(adapter.send({ to: '+233552148347', message: 'Test' }))
      .rejects.toThrow('API success=false');
  });

  it('retries on HTTP error and eventually fails', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: false, status: 500, text: () => Promise.resolve('Server Error') })
      .mockResolvedValueOnce({ ok: false, status: 502, text: () => Promise.resolve('Bad Gateway') })
      .mockResolvedValueOnce({ ok: false, status: 503, text: () => Promise.resolve('Service Unavailable') });

    await expect(adapter.send({ to: '+233552148347', message: 'Test' }))
      .rejects.toThrow('HTTP 503');
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('retries on timeout and eventually fails', async () => {
    mockFetch
      .mockRejectedValueOnce(new Error('AbortError'))
      .mockRejectedValueOnce(new Error('AbortError'))
      .mockRejectedValueOnce(new Error('AbortError'));

    await expect(adapter.send({ to: '+233552148347', message: 'Test' }))
      .rejects.toThrow('AbortError');
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('alerts on low balance once per day', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({
        success: true,
        balance: { deducted: 1, remaining: 25 },
        data: { recipients_count: 1, status: 'queued', job_id: 'job-123' },
      })),
    });

    // First send - should alert
    await adapter.send({ to: '+233552148347', message: 'Test 1' });
    expect(adapter.emailAlertFn).toHaveBeenCalledTimes(1);
    expect(adapter.emailAlertFn).toHaveBeenCalledWith(expect.objectContaining({
      subject: 'SasuSync Low Balance Alert',
    }));

    // Second send same day - should NOT alert again
    await adapter.send({ to: '+233552148347', message: 'Test 2' });
    expect(adapter.emailAlertFn).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid phone numbers before sending', async () => {
    await expect(adapter.send({ to: '+15551234567', message: 'Test' }))
      .rejects.toThrow('Invalid phone number format');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('warns at startup if sender ID invalid', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new SasuSyncSmsAdapter({ apiKey: 'key', senderId: 'Invalid@Sender' });
    expect(consoleWarn).toHaveBeenCalledWith(expect.stringContaining('Sender ID validation failed'));
    consoleWarn.mockRestore();
  });
});

describe('DryRunSmsAdapter', () => {
  let adapter;

  beforeEach(() => {
    adapter = new DryRunSmsAdapter();
  });

  it('logs masked numbers only', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    await adapter.send({ to: '+233552148347', message: 'Test message', metadata: { type: 'test' } });
    expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining('to=2335****8347'));
    expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining('"Test message"'));
    consoleLog.mockRestore();
  });

  it('tracks sent messages', async () => {
    await adapter.send({ to: '+233552148347', message: 'Test 1' });
    await adapter.send({ to: '0552148347', message: 'Test 2' });
    const messages = adapter.getSentMessages();
    expect(messages.length).toBe(2);
    expect(messages[0].maskedTo).toBe('2335****8347');
    expect(messages[1].maskedTo).toBe('2335****8347');
  });
});

describe('createSmsAdapter', () => {
  it('returns SasuSyncSmsAdapter for provider=sasusync', () => {
    const config = {
      sms: { provider: 'sasusync', apiKey: 'key', senderId: 'Test', lowBalanceThreshold: 50 },
    };
    const adapter = createSmsAdapter(config);
    expect(adapter).toBeInstanceOf(SasuSyncSmsAdapter);
  });

  it('returns DryRunSmsAdapter for other providers', () => {
    const config = { sms: { provider: 'dry-run' } };
    const adapter = createSmsAdapter(config);
    expect(adapter).toBeInstanceOf(DryRunSmsAdapter);
  });
});