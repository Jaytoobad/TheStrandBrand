import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DryRunSmsAdapter, SasuSyncSmsAdapter, createSmsAdapter } from '../lib/sms-adapter.js';

describe('DryRunSmsAdapter', () => {
  let adapter;

  beforeEach(() => {
    adapter = new DryRunSmsAdapter();
  });

  it('logs message and returns success', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const result = await adapter.send({
      to: '+233541988028',
      message: 'Test message',
      metadata: { incidentId: 'inc-123', type: 'detected' },
    });

    expect(result.success).toBe(true);
    expect(result.to).toBe('+233541988028');
    expect(result.message).toBe('Test message');
    expect(result.provider).toBe('dry-run');
    expect(result.metadata).toEqual({ incidentId: 'inc-123', type: 'detected' });
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('[DRY-RUN SMS] to=+233541988028 message="Test message"')
    );
    consoleSpy.mockRestore();
  });

  it('sanitizes input (truncates long phone and message)', async () => {
    const longPhone = '+23354198802812345678901234567890';
    const longMessage = 'a'.repeat(2000);

    const result = await adapter.send({ to: longPhone, message: longMessage });

    expect(result.to.length).toBeLessThanOrEqual(20);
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

  beforeEach(() => {
    adapter = new SasuSyncSmsAdapter({
      apiKey: 'test-api-key',
      senderId: 'StrandBrand',
      baseUrl: 'https://sms.sasusync.com/api/v1',
    });
    vi.resetAllMocks();
  });

  it('throws if apiKey is missing', () => {
    expect(() => new SasuSyncSmsAdapter({ apiKey: '', senderId: 'Test' })).toThrow('SASUSYNC_API_KEY is required');
  });

  it('throws if senderId is missing', () => {
    expect(() => new SasuSyncSmsAdapter({ apiKey: 'key', senderId: '' })).toThrow('SASUSYNC_SENDER_ID is required');
  });

  it('sends SMS with correct payload', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify({ messageId: 'msg-123', status: 'sent' }),
      json: async () => ({ messageId: 'msg-123', status: 'sent' }),
    });

    const result = await adapter.send({
      to: '+233541988028',
      message: 'Test message',
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://sms.sasusync.com/api/v1/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-API-Key': 'test-api-key',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          sender: 'StrandBrand',
          message: 'Test message',
          recipients: ['+233541988028'],
        }),
      })
    );
    expect(result.success).toBe(true);
    expect(result.response.messageId).toBe('msg-123');
  });

  it('throws on API error', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'Unauthorized',
    });

    await expect(adapter.send({ to: '+233541988028', message: 'Test' }))
      .rejects.toThrow('SasuSync SMS failed (401)');
  });

  it('sanitizes sender ID (max 11 chars)', async () => {
    const longSenderAdapter = new SasuSyncSmsAdapter({
      apiKey: 'test-key',
      senderId: 'VeryLongSenderID12345',
    });

    global.fetch = vi.fn().mockResolvedValue({ 
      ok: true, 
      text: async () => '{}',
      json: async () => ({}) 
    });

    await longSenderAdapter.send({ to: '+233541988028', message: 'Test' });

    const callBody = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(callBody.sender.length).toBeLessThanOrEqual(11);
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
});