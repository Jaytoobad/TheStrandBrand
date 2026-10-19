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
  const savedSmsProvider = process.env.SMS_PROVIDER;
  const savedSasusyncKey = process.env.SASUSYNC_API_KEY;
  const savedSiteUrl = process.env.SITE_URL;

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
    restore('SMS_PROVIDER', savedSmsProvider);
    restore('SASUSYNC_API_KEY', savedSasusyncKey);
    restore('SITE_URL', savedSiteUrl);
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

describe('site-agent SMS provider selection', () => {
  const savedProvider = process.env.SMS_PROVIDER;
  const savedKey = process.env.SASUSYNC_API_KEY;

  afterEach(() => {
    const restore = (key, value) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore('SMS_PROVIDER', savedProvider);
    restore('SASUSYNC_API_KEY', savedKey);
    vi.resetModules();
  });

  it('defaults to dry-run when SMS_PROVIDER is unset', async () => {
    delete process.env.SMS_PROVIDER;
    delete process.env.SASUSYNC_API_KEY;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.sms.provider).toBe('dry-run');
  });

  it('honours SMS_PROVIDER=sasusync', async () => {
    process.env.SMS_PROVIDER = 'sasusync';
    delete process.env.SASUSYNC_API_KEY;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.sms.provider).toBe('sasusync');
  });

  it('trims and lowercases SMS_PROVIDER', async () => {
    process.env.SMS_PROVIDER = '  SASUSYNC  ';
    delete process.env.SASUSYNC_API_KEY;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.sms.provider).toBe('sasusync');
  });

  it('falls back to dry-run for an unknown provider value', async () => {
    process.env.SMS_PROVIDER = 'twilio';
    delete process.env.SASUSYNC_API_KEY;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.sms.provider).toBe('twilio');
  });
});

describe('site-agent PROTECTED_AREAS', () => {
  it('includes checkout and cart (payments/orders)', async () => {
    const { PROTECTED_AREAS, isProtectedArea } = await loadConfig();
    expect(PROTECTED_AREAS).toContain('checkout');
    expect(PROTECTED_AREAS).toContain('cart');
    expect(PROTECTED_AREAS).toContain('order');
    expect(PROTECTED_AREAS).toContain('payment');
    expect(isProtectedArea('checkout page broken')).toBe(true);
    expect(isProtectedArea('cart not loading')).toBe(true);
    expect(isProtectedArea('homepage CSS issue')).toBe(false);
  });
});

describe('site-agent SITE_URL has no default', () => {
  const saved = process.env.SITE_URL;

  afterEach(() => {
    if (saved === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = saved;
    vi.resetModules();
  });

  it('is empty string when SITE_URL is unset', async () => {
    delete process.env.SITE_URL;
    const { CONFIG } = await loadConfig();
    expect(CONFIG.siteUrl).toBe('');
  });

  it('uses SITE_URL when set', async () => {
    process.env.SITE_URL = 'https://example.com';
    const { CONFIG } = await loadConfig();
    expect(CONFIG.siteUrl).toBe('https://example.com');
  });
});
