import { describe, it, expect, vi, afterEach } from 'vitest';

async function loadConfig() {
  vi.resetModules();
  return await import('../config.js');
}

describe('site-agent config kill switches', () => {
  const savedSiteAgent = process.env.SITE_AGENT_ENABLED;
  const savedAutoFix = process.env.AUTO_FIX_ENABLED;
  const savedProtected = process.env.AUTO_FIX_PROTECTED_AREAS;
  const savedCustomerSms = process.env.CUSTOMER_SMS_ENABLED;
  const savedAi = process.env.AI_ENABLED;

  afterEach(() => {
    const restore = (key, value) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore('SITE_AGENT_ENABLED', savedSiteAgent);
    restore('AUTO_FIX_ENABLED', savedAutoFix);
    restore('AUTO_FIX_PROTECTED_AREAS', savedProtected);
    restore('CUSTOMER_SMS_ENABLED', savedCustomerSms);
    restore('AI_ENABLED', savedAi);
    vi.resetModules();
  });

  it.each([
    [' true\n', true],
    ['TRUE', true],
    ['true', true],
    ['', false],
    ['false', false],
    ['yes', false],
  ])('SITE_AGENT_ENABLED=%j => enabled=%s', async (value, expected) => {
    process.env.SITE_AGENT_ENABLED = value;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.enabled).toBe(expected);
  });

  it('SITE_AGENT_ENABLED undefined => enabled=false', async () => {
    delete process.env.SITE_AGENT_ENABLED;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.enabled).toBe(false);
  });

  it('other kill switches stay strict (no trimming, no case folding)', async () => {
    process.env.SITE_AGENT_ENABLED = 'true';
    process.env.AUTO_FIX_ENABLED = ' true\n';
    process.env.AUTO_FIX_PROTECTED_AREAS = 'TRUE';
    process.env.CUSTOMER_SMS_ENABLED = ' true\n';
    process.env.AI_ENABLED = 'TRUE';
    const { CONFIG } = await loadConfig();
    expect(CONFIG.autoFixEnabled).toBe(false);
    expect(CONFIG.autoFixProtectedAreas).toBe(false);
    expect(CONFIG.sms.customerSmsEnabled).toBe(false);
    expect(CONFIG.ai.enabled).toBe(false);
  });
});

describe('SMS provider', () => {
  const saved = process.env.SMS_PROVIDER;

  afterEach(() => {
    if (saved === undefined) delete process.env.SMS_PROVIDER;
    else process.env.SMS_PROVIDER = saved;
    vi.resetModules();
  });

  it('defaults to sasusync when SMS_PROVIDER is unset', async () => {
    delete process.env.SMS_PROVIDER;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.sms.provider).toBe('sasusync');
  });

  it('honours SMS_PROVIDER=dry-run', async () => {
    process.env.SMS_PROVIDER = 'dry-run';
    const { CONFIG } = await loadConfig();
    expect(CONFIG.sms.provider).toBe('dry-run');
  });

  it('trims and lowercases SMS_PROVIDER', async () => {
    process.env.SMS_PROVIDER = ' DRY-RUN ';
    const { CONFIG } = await loadConfig();
    expect(CONFIG.sms.provider).toBe('dry-run');
  });
});

describe('vercel rollback window', () => {
  const saved = process.env.VERCEL_ROLLBACK_WINDOW_MINUTES;

  afterEach(() => {
    if (saved === undefined) delete process.env.VERCEL_ROLLBACK_WINDOW_MINUTES;
    else process.env.VERCEL_ROLLBACK_WINDOW_MINUTES = saved;
    vi.resetModules();
  });

  it('defaults to 60 minutes', async () => {
    delete process.env.VERCEL_ROLLBACK_WINDOW_MINUTES;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.vercel.rollbackWindowMinutes).toBe(60);
  });

  it('honours VERCEL_ROLLBACK_WINDOW_MINUTES', async () => {
    process.env.VERCEL_ROLLBACK_WINDOW_MINUTES = '120';
    const { CONFIG } = await loadConfig();
    expect(CONFIG.vercel.rollbackWindowMinutes).toBe(120);
  });

  it('keeps the Vercel token/project fields on the same object', async () => {
    process.env.VERCEL_TOKEN = 'test-token';
    process.env.VERCEL_PROJECT_ID = 'test-project';
    const { CONFIG } = await loadConfig();
    expect(CONFIG.vercel.token).toBe('test-token');
    expect(CONFIG.vercel.projectId).toBe('test-project');
    expect(CONFIG.vercel.rollbackWindowMinutes).toBeTypeOf('number');
  });
});
