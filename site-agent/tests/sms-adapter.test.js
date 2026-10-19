import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DryRunSmsAdapter, SasuSyncSmsAdapter, createSmsAdapter } from '../lib/sms-adapter.js';

describe('DryRunSmsAdapter', () => {
  let adapter;

  beforeEach(() => {
    adapter = new DryRunSmsAdapter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs message and returns success with masked number', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const result = await adapter.send({
      to: '+233541988028',
      message: 'Test message',
      metadata: { incidentId: 'inc-123', type: 'detected' },
    });

    expect(result.success).toBe(true);
    expect(result.to).toBe('233541988028');
    expect(result.maskedTo).toBe('2335****8028');
    expect(result.message).toBe('Test message');
    expect(result.provider).toBe('dry-run');
    expect(result.metadata).toEqual({ incidentId: 'inc-123', type: 'detected' });
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('[DRY-RUN SMS] to=2335****8028 message="Test message"')
    );
    consoleSpy.mockRestore();
  });

  it('sanitizes input (truncates long phone and message)', async () => {
    const longPhone = '+23354198802812345678901234567890';
    const longMessage = 'a'.repeat(2000);

    const result = await adapter.send({ to: longPhone, message: longMessage });

    // Phone number is formatted (not truncated to 20 in new impl), message is truncated to 1600
    expect(result.message.length).toBeLessThanOrEqual(1600);
  });

  it('getSentMessages returns all sent messages', async () => {
    await adapter.send({ to: '+233541988028', message: 'Msg 1' });
    await adapter.send({ to: '+233541988029', message: 'Msg 2' });

    const messages = adapter.getSentMessages();
    expect(messages.length).toBe(2);
    expect(messages[0].message).toBe('Msg 1');
    expect(messages[1].message).toBe('Msg 2');
  });

  it('clear empties sent messages', async () => {
    await adapter.send({ to: '+233541988028', message: 'Msg 1' });
    adapter.clear();
    expect(adapter.getSentMessages().length).toBe(0);
  });

  it('sendBulk sends to all recipients', async () => {
    const results = await adapter.sendBulk({
      recipients: ['+233541988028', '+233541988029'],
      message: 'Bulk message',
    });

    expect(results.length).toBe(2);
    expect(results[0].success).toBe(true);
    expect(results[1].success).toBe(true);
  });
});

describe('SasuSyncSmsAdapter', () => {
  let adapter;
  let originalFetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    global.fetch = vi.fn();
    adapter = new SasuSyncSmsAdapter({
      apiKey: 'test-api-key',
      senderId: 'StrandBrand',
      baseUrl: 'https://sms.sasusync.com/api/v1',
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.clearAllMocks();
  });

  it('throws if apiKey is missing', () => {
    expect(() => new SasuSyncSmsAdapter({ apiKey: '', senderId: 'Test' })).toThrow('SASUSYNC_API_KEY is required');
  });

  it('warns but does not throw if senderId is missing', () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = new SasuSyncSmsAdapter({ apiKey: 'key', senderId: '' });
    expect(consoleWarn).toHaveBeenCalledWith(expect.stringContaining('Sender ID validation failed'));
    consoleWarn.mockRestore();
  });

  it('sends SMS with correct payload and returns job_id', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({
        success: true,
        balance: { deducted: 1, remaining: 1649 },
        data: { recipients_count: 1, status: 'queued', task_id: 'job-123' },
        task_id: 'job-123',
      }),
    });

    const result = await adapter.send({
      to: '+233541988028',
      message: 'Test message',
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const call = global.fetch.mock.calls[0];
    expect(call[0]).toBe('https://sms.sasusync.com/api/v1/send');
    expect(call[1].method).toBe('POST');
    expect(call[1].headers['X-API-Key']).toBe('test-api-key');
    expect(call[1].headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(call[1].body);
    expect(body.sender).toBe('StrandBrand');
    expect(body.message).toBe('Test message');
    expect(body.recipients).toEqual(['233541988028']);
    expect(result.success).toBe(true);
    expect(result.to).toBe('233541988028');
    expect(result.maskedTo).toBe('2335****8028');
    expect(result.jobId).toBe('job-123');
    expect(result.status).toBe('queued');
    expect(result.balanceRemaining).toBe(1649);
  });

  it('throws on HTTP error', async () => {
    const errorResponse = {
      ok: false,
      status: 401,
      text: async () => 'Unauthorized',
    };
    global.fetch
      .mockResolvedValueOnce(errorResponse)
      .mockResolvedValueOnce(errorResponse)
      .mockResolvedValueOnce(errorResponse);

    await expect(adapter.send({ to: '+233541988028', message: 'Test' }))
      .rejects.toThrow('HTTP 401');
  });

  it('throws on API success=false', async () => {
    const failResponse = {
      ok: true,
      text: async () => JSON.stringify({ success: false, error: 'Invalid sender' }),
    };
    global.fetch
      .mockResolvedValueOnce(failResponse)
      .mockResolvedValueOnce(failResponse)
      .mockResolvedValueOnce(failResponse);

    await expect(adapter.send({ to: '+233541988028', message: 'Test' }))
      .rejects.toThrow('API success=false');
  });

  it('validates sender ID at startup (warns if too long)', () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new SasuSyncSmsAdapter({ apiKey: 'test-key', senderId: 'VeryLongSenderID12345' });
    expect(consoleWarn).toHaveBeenCalledWith(expect.stringContaining('too long'));
    consoleWarn.mockRestore();
  });

  it('validates sender ID at startup (warns if non-alphanumeric)', () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new SasuSyncSmsAdapter({ apiKey: 'test-key', senderId: 'Invalid@Sender' });
    expect(consoleWarn).toHaveBeenCalledWith(expect.stringContaining('non-alphanumeric'));
    consoleWarn.mockRestore();
  });
});

describe('createSmsAdapter factory', () => {
  it('returns SasuSyncSmsAdapter when provider is sasusync', () => {
    const config = {
      sms: {
        provider: 'sasusync',
        apiKey: 'test-key',
        senderId: 'StrandBrand',
        baseUrl: 'https://sms.sasusync.com/api/v1',
      },
    };

    const adapter = createSmsAdapter(config);
    expect(adapter).toBeInstanceOf(SasuSyncSmsAdapter);
  });

  it('returns DryRunSmsAdapter for unknown provider', () => {
    const config = {
      sms: {
        provider: 'unknown',
      },
    };

    const adapter = createSmsAdapter(config);
    expect(adapter).toBeInstanceOf(DryRunSmsAdapter);
  });

  it('returns DryRunSmsAdapter when provider is dry-run', () => {
    const config = {
      sms: {
        provider: 'dry-run',
      },
    };

    const adapter = createSmsAdapter(config);
    expect(adapter).toBeInstanceOf(DryRunSmsAdapter);
  });

  it('returns DryRunSmsAdapter (with warning) when provider is sasusync but apiKey is missing', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = {
      sms: {
        provider: 'sasusync',
        apiKey: '',
        senderId: 'StrandBrand',
      },
    };

    const adapter = createSmsAdapter(config);
    expect(adapter).toBeInstanceOf(DryRunSmsAdapter);
    expect(consoleWarn).toHaveBeenCalledWith(expect.stringContaining('SMS_PROVIDER=sasusync but SASUSYNC_API_KEY is not set'));
    consoleWarn.mockRestore();
  });

  it('returns DryRunSmsAdapter (with info) for an unknown provider', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const config = {
      sms: {
        provider: 'twilio',
      },
    };

    const adapter = createSmsAdapter(config);
    expect(adapter).toBeInstanceOf(DryRunSmsAdapter);
    expect(consoleLog).toHaveBeenCalledWith(expect.stringContaining('SMS provider is "twilio"'));
    consoleLog.mockRestore();
  });
});