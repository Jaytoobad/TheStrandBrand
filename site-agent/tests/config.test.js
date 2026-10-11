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
