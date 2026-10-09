// site-agent/lib/email-sender.test.js
// Tests for Brevo email sender

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BrevoEmailSender, createEmailSender, maskEmail, formatAccraTime } from './email-sender.js';

const ORIGINAL_ENV = { ...process.env };

function setEnv(env) {
  Object.keys(process.env).forEach(k => delete process.env[k]);
  Object.assign(process.env, env);
}

function restoreEnv() {
  Object.keys(process.env).forEach(k => delete process.env[k]);
  Object.assign(process.env, ORIGINAL_ENV);
}

describe('maskEmail', () => {
  it('masks standard email', () => {
    expect(maskEmail('admin@example.com')).toBe('ad***n@example.com');
  });

  it('handles short local part', () => {
    expect(maskEmail('a@b.com')).toBe('**@b.com');
  });

  it('handles invalid input', () => {
    expect(maskEmail('invalid')).toBe('invalid');
    expect(maskEmail('')).toBe('invalid');
  });
});

describe('formatAccraTime', () => {
  it('formats date in Accra timezone', () => {
    const date = new Date('2026-10-09T12:00:00Z');
    const formatted = formatAccraTime(date);
    expect(formatted).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
  });
});

describe('BrevoEmailSender', () => {
  let sender;
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('forces dry-run when required config incomplete even if dryRun=false passed', () => {
    // With apiKey but no fromEmail -> forces dry-run, doesn't throw
    const sender1 = new BrevoEmailSender({ apiKey: 'key', dryRun: false });
    expect(sender1.dryRun).toBe(true);

    // With apiKey and fromEmail but no adminEmails -> forces dry-run
    const sender2 = new BrevoEmailSender({ apiKey: 'key', fromEmail: 'a@b.com', dryRun: false });
    expect(sender2.dryRun).toBe(true);

    // All required config provided -> no throw, dryRun=false
    const sender3 = new BrevoEmailSender({ apiKey: 'key', fromEmail: 'a@b.com', adminEmails: ['admin@test.com'], dryRun: false });
    expect(sender3.dryRun).toBe(false);
  });

  it('forces dry-run when apiKey missing even if dryRun=false passed', async () => {
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    
    // No apiKey -> dryRun becomes true automatically even if dryRun: false passed
    const sender1 = new BrevoEmailSender({ dryRun: false });
    expect(sender1.dryRun).toBe(true);
    const result1 = await sender1.send({ to: 'a@b.com', subject: 'Test', body: 'Body' });
    expect(result1).toEqual({ success: true, dryRun: true, messageId: 'dry-run' });

    // Has apiKey but no fromEmail -> dryRun becomes true (since !this.dryRun block validates)
    const sender2 = new BrevoEmailSender({ apiKey: 'key' });
    expect(sender2.dryRun).toBe(true);
    const result2 = await sender2.send({ to: 'a@b.com', subject: 'Test', body: 'Body' });
    expect(result2).toEqual({ success: true, dryRun: true, messageId: 'dry-run' });

    consoleSpy.mockRestore();
  });

  it('logs and returns dry-run result when dryRun=true', async () => {
    sender = new BrevoEmailSender({
      apiKey: 'test-key',
      fromEmail: 'a@b.com',
      adminEmails: ['admin@test.com'],
      dryRun: true,
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const result = await sender.send({ to: 'admin@test.com', subject: 'Test', body: 'Body' });

    expect(result).toEqual({ success: true, dryRun: true, messageId: 'dry-run' });
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('[DRY-RUN EMAIL]'));
    consoleSpy.mockRestore();
  });

  it('sends email successfully on first attempt', async () => {
    sender = new BrevoEmailSender({
      apiKey: 'test-api-key',
      fromEmail: 'alerts@test.com',
      fromName: 'Test Alerts',
      adminEmails: ['admin1@test.com', 'admin2@test.com'],
      dryRun: false,
    });

    fetchMock.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ messageId: 'msg-123' })),
    });

    const result = await sender.send({ to: 'admin@test.com', subject: 'Test Subject', body: 'Test body' });

    expect(result).toEqual({ success: true, messageId: 'msg-123', dryRun: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0];
    expect(call[0]).toBe('https://api.brevo.com/v3/smtp/email');
    expect(call[1].method).toBe('POST');
    expect(call[1].headers['api-key']).toBe('test-api-key');
    const payload = JSON.parse(call[1].body);
    expect(payload.sender).toEqual({ email: 'alerts@test.com', name: 'Test Alerts' });
    expect(payload.to).toEqual([{ email: 'admin@test.com' }]);
    expect(payload.subject).toBe('Test Subject');
    expect(payload.htmlContent).toContain('Test body');
    expect(payload.textContent).toContain('Test body');
  });

  it('handles multiple recipients', async () => {
    sender = new BrevoEmailSender({
      apiKey: 'test-api-key',
      fromEmail: 'alerts@test.com',
      fromName: 'Test Alerts',
      adminEmails: ['admin1@test.com', 'admin2@test.com'],
      dryRun: false,
    });

    fetchMock.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ messageId: 'msg-456' })),
    });

    const result = await sender.send({ to: ['a@test.com', 'b@test.com'], subject: 'Test', body: 'Body' });

    expect(result.success).toBe(true);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.to).toEqual([{ email: 'a@test.com' }, { email: 'b@test.com' }]);
  });

  it('retries on network failure with exponential backoff', async () => {
    sender = new BrevoEmailSender({
      apiKey: 'test-api-key',
      fromEmail: 'alerts@test.com',
      fromName: 'Test Alerts',
      adminEmails: ['admin1@test.com', 'admin2@test.com'],
      dryRun: false,
    });

    fetchMock
      .mockRejectedValueOnce(new Error('Network error'))
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ messageId: 'msg-789' })),
      });

    const start = Date.now();
    const result = await sender.send({ to: 'admin@test.com', subject: 'Test', body: 'Body' });
    const elapsed = Date.now() - start;

    expect(result).toEqual({ success: true, messageId: 'msg-789', dryRun: false });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(elapsed).toBeGreaterThanOrEqual(2500);
  });

  it('returns failure after max retries', async () => {
    sender = new BrevoEmailSender({
      apiKey: 'test-api-key',
      fromEmail: 'alerts@test.com',
      fromName: 'Test Alerts',
      adminEmails: ['admin1@test.com', 'admin2@test.com'],
      dryRun: false,
    });

    fetchMock.mockRejectedValue(new Error('Network error'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await sender.send({ to: 'admin@test.com', subject: 'Test', body: 'Body' });

    expect(result).toEqual({ success: false, error: 'Network error', dryRun: false });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // console.error is called with multiple args, check the first call contains the failure message
    const errorCall = consoleSpy.mock.calls[0];
    expect(errorCall[0]).toContain('FAILED after 3 attempts');
    consoleSpy.mockRestore();
  });

  it('handles Brevo HTTP error response', async () => {
    sender = new BrevoEmailSender({
      apiKey: 'test-api-key',
      fromEmail: 'alerts@test.com',
      fromName: 'Test Alerts',
      adminEmails: ['admin1@test.com', 'admin2@test.com'],
      dryRun: false,
    });

    const errorResponse = {
      ok: false,
      status: 401,
      text: () => Promise.resolve(JSON.stringify({ code: 'unauthorized', message: 'Invalid API key' })),
    };
    fetchMock.mockResolvedValue(errorResponse);

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await sender.send({ to: 'admin@test.com', subject: 'Test', body: 'Body' });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Brevo HTTP 401');
    expect(fetchMock).toHaveBeenCalledTimes(3); // retries on HTTP errors too
    consoleSpy.mockRestore();
  });

  it('handles timeout', async () => {
    sender = new BrevoEmailSender({
      apiKey: 'test-api-key',
      fromEmail: 'alerts@test.com',
      fromName: 'Test Alerts',
      adminEmails: ['admin1@test.com', 'admin2@test.com'],
      dryRun: false,
    });

    fetchMock.mockImplementationOnce(() => new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Aborted')), 200);
    }));

    const result = await sender.send({ to: 'admin@test.com', subject: 'Test', body: 'Body' });

    expect(result.success).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('builds proper HTML body', () => {
    const body = 'Line 1\nLine 2\n\nLine 3';
    const html = sender.buildHtmlBody(body);
    expect(html).toContain('StrandBrand Site Alert');
    expect(html).toContain('Line 1<br>Line 2<br>Line 3');
    expect(html).toContain('Site Reliability Agent');
  });

  it('strips HTML correctly', () => {
    const html = '<p>Hello <b>World</b></p>&nbsp;extra';
    const text = sender.stripHtml(html);
    expect(text).toBe('Hello World extra');
  });

  it('sendAlert convenience method works', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ messageId: 'msg-alert' })),
    });

    const result = await sender.sendAlert({
      subject: 'Alert Subject',
      incidentId: 'INC-123',
      severity: 'critical',
      trigger: '/checkout',
      time: '09/10/2026 12:00:00',
      action: 'Investigate immediately',
    });

    expect(result.success).toBe(true);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.to).toEqual([{ email: 'admin1@test.com' }, { email: 'admin2@test.com' }]);
    expect(payload.subject).toBe('Alert Subject');
    expect(payload.textContent).toContain('Incident: INC-123');
    expect(payload.textContent).toContain('Severity: critical');
    expect(payload.textContent).toContain('Affected page: /checkout');
    expect(payload.textContent).toContain('Time (Accra): 09/10/2026 12:00:00');
    expect(payload.textContent).toContain('Suggested action: Investigate immediately');
  });
});

describe('createEmailSender', () => {
  beforeEach(() => {
    setEnv({});
  });

  afterEach(() => {
    restoreEnv();
  });

  it('returns dry-run sender when BREVO_AGENT_API_KEY not set', () => {
    process.env.EMAIL_FROM = 'alerts@test.com';
    process.env.ADMIN_EMAILS = 'admin@test.com';
    process.env.EMAIL_DRY_RUN = 'true';

    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sender = createEmailSender({});
    expect(sender.dryRun).toBe(true);
    consoleSpy.mockRestore();
  });

  it('returns configured sender when all env vars set', () => {
    const config = {
      email: {
        apiKey: 'test-key',
        fromEmail: 'alerts@test.com',
        fromName: 'Custom Name',
        adminEmails: ['admin1@test.com', 'admin2@test.com'],
        dryRun: false,
      },
    };

    const sender = createEmailSender(config);
    expect(sender.dryRun).toBe(false);
    expect(sender.apiKey).toBe('test-key');
    expect(sender.fromEmail).toBe('alerts@test.com');
    expect(sender.fromName).toBe('Custom Name');
    expect(sender.adminEmails).toEqual(['admin1@test.com', 'admin2@test.com']);
  });

  it('handles empty ADMIN_EMAILS', () => {
    process.env.BREVO_AGENT_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'alerts@test.com';
    process.env.ADMIN_EMAILS = '';

    const sender = createEmailSender({});
    expect(sender.dryRun).toBe(true); // falls back to dry-run since no admin emails
  });

  it('uses config object when provided', () => {
    const config = {
      email: {
        apiKey: 'config-key',
        fromEmail: 'config@test.com',
        fromName: 'Config Name',
        adminEmails: ['config-admin@test.com'],
        dryRun: false,
      },
    };

    const sender = createEmailSender(config);
    expect(sender.dryRun).toBe(false);
    expect(sender.apiKey).toBe('config-key');
    expect(sender.fromEmail).toBe('config@test.com');
    expect(sender.fromName).toBe('Config Name');
    expect(sender.adminEmails).toEqual(['config-admin@test.com']);
  });
});