import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Notifier } from '../lib/notifier.js';
import { StateManager } from '../lib/state.js';
import { DryRunSmsAdapter } from '../lib/sms-adapter.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Fake supabase-js client for the single query shape
// getAffectedCustomers uses: from('orders').select(...).gte(...).limit(...)
// The chain is thenable, like the real PostgREST builder.
function createFakeOrdersClient(seedRows, options = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const call = { table };
      calls.push(call);
      const builder = {
        select(cols) { call.select = cols; return builder; },
        gte(col, val) { call.gte = { col, val }; return builder; },
        limit(n) { call.limit = n; return builder; },
        then(onFulfilled) {
          return Promise.resolve(
            onFulfilled
              ? onFulfilled(options.error ? { data: null, error: options.error } : { data: seedRows, error: null })
              : (options.error ? { data: null, error: options.error } : { data: seedRows, error: null }),
          );
        },
      };
      return builder;
    },
  };
}

function makeCustomer(phone) {
  return { phone, hash: 'hash-' + phone };
}

describe('Notifier.getAffectedCustomers', () => {
  let notifier;
  let stateManager;
  let stateFile;

  const config = {
    sms: {
      adminPhone: '+233541988028',
      alternateAdminPhone: '+233541988029',
      dailySmsCap: 100,
      maxRecipientsPerIncident: 5,
      customerSmsDelayMinutes: 5,
      customerOrderWindowDays: 30,
      optOutPhones: [],
      customerSmsEnabled: true,
    },
    supabase: { url: 'https://db.supabase.co', serviceRoleKey: 'service-key' },
    paths: { stateFile: null },
  };

  beforeEach(() => {
    stateFile = path.join(os.tmpdir(), `test-state-notifier-cust-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    config.paths.stateFile = stateFile;
    stateManager = new StateManager({ stateFile });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
  });

  it('does the minimal read: customer_phone only, 30-day window, capped', async () => {
    const client = createFakeOrdersClient([
      { customer_phone: '233541234567' },
      { customer_phone: '233541234567' }, // duplicate
      { customer_phone: '+233541987654' },
    ]);
    notifier = new Notifier({
      config,
      smsAdapter: new DryRunSmsAdapter(),
      stateManager,
      supabaseClient: client,
    });

    const customers = await notifier.getAffectedCustomers({ id: 'inc-1' });

    expect(client.calls.length).toBe(1);
    expect(client.calls[0].table).toBe('orders');
    expect(client.calls[0].select).toBe('customer_phone');
    expect(client.calls[0].gte.col).toBe('created_at');
    expect(client.calls[0].limit).toBe(5);

    const daysAgo = (Date.now() - new Date(client.calls[0].gte.val).getTime()) / 86400000;
    expect(daysAgo).toBeGreaterThan(29);
    expect(daysAgo).toBeLessThan(30.1);

    // Deduplicated and hashed.
    expect(customers.length).toBe(2);
    expect(customers[0].phone).toBe('233541234567');
    expect(customers[0].hash).toMatch(/^[a-f0-9]{16}$/);
  });

  it('excludes opt-out phones', async () => {
    const client = createFakeOrdersClient([
      { customer_phone: '233541234567' },
      { customer_phone: '233541987654' },
    ]);
    const configWithOptOut = {
      ...config,
      sms: { ...config.sms, optOutPhones: ['233541234567'] },
    };
    notifier = new Notifier({
      config: configWithOptOut,
      smsAdapter: new DryRunSmsAdapter(),
      stateManager,
      supabaseClient: client,
    });

    const customers = await notifier.getAffectedCustomers({ id: 'inc-1' });
    expect(customers.map(c => c.phone)).toEqual(['233541987654']);
  });

  it('returns no customers when Supabase is not configured', async () => {
    notifier = new Notifier({
      config: { ...config, supabase: { url: '', serviceRoleKey: '' } },
      smsAdapter: new DryRunSmsAdapter(),
      stateManager,
      supabaseClient: null,
    });
    expect(await notifier.getAffectedCustomers({ id: 'inc-1' })).toEqual([]);
  });

  it('returns no customers when the query fails', async () => {
    const client = createFakeOrdersClient([], { error: { message: 'RLS denied' } });
    notifier = new Notifier({
      config,
      smsAdapter: new DryRunSmsAdapter(),
      stateManager,
      supabaseClient: client,
    });
    expect(await notifier.getAffectedCustomers({ id: 'inc-1' })).toEqual([]);
  });

  it('caps customer SMS at maxRecipientsPerIncident', async () => {
    const smsAdapter = new DryRunSmsAdapter();
    notifier = new Notifier({ config, smsAdapter, stateManager });
    const incident = stateManager.createIncident({ id: 'inc-cap', trigger: 'home' });
    const customers = Array.from({ length: 12 }, (_, i) =>
      makeCustomer(`23354100000${i}`));

    await notifier.sendCustomerAlerts(incident, customers, 'down');

    expect(smsAdapter.getSentMessages().length).toBe(5); // cap
  });

  it('sends "fixed" only after a "down" SMS was sent (one-down/one-fixed)', async () => {
    const smsAdapter = new DryRunSmsAdapter();
    notifier = new Notifier({ config, smsAdapter, stateManager });
    const incident = stateManager.createIncident({ id: 'inc-one', trigger: 'home' });
    const customers = [makeCustomer('233541234567')];

    // "fixed" without "down" -> nothing sent
    const fixedOnly = await notifier.sendCustomerAlerts(incident, customers, 'fixed');
    expect(fixedOnly).toEqual([]);
    expect(smsAdapter.getSentMessages().length).toBe(0);

    // "down" first, then "fixed"
    await notifier.sendCustomerAlerts(incident, customers, 'down');
    const fixed = await notifier.sendCustomerAlerts(incident, customers, 'fixed');
    expect(fixed.length).toBe(1);
    expect(smsAdapter.getSentMessages().length).toBe(2);

    // "down" again -> deduplicated, nothing new
    await notifier.sendCustomerAlerts(incident, customers, 'down');
    expect(smsAdapter.getSentMessages().length).toBe(2);
  });

  it('stops customer SMS at the daily cap', async () => {
    const smsAdapter = new DryRunSmsAdapter();
    notifier = new Notifier({ config, smsAdapter, stateManager });
    const incident = stateManager.createIncident({ id: 'inc-daily', trigger: 'home' });
    stateManager.incrementDailyCounter('smsCount', 100); // at cap

    const results = await notifier.sendCustomerAlerts(
      incident, [makeCustomer('233541234567')], 'down',
    );
    expect(results).toEqual([]);
    expect(smsAdapter.getSentMessages().length).toBe(0);
  });
});

describe('Notifier customer SMS kill switch', () => {
  let notifier;
  let stateManager;
  let stateFile;

  const baseConfig = {
    sms: {
      adminPhone: '+233541988028',
      alternateAdminPhone: '+233541988029',
      dailySmsCap: 100,
      maxRecipientsPerIncident: 5,
      customerSmsDelayMinutes: 5,
      customerOrderWindowDays: 30,
      optOutPhones: [],
      customerSmsEnabled: false,
    },
    supabase: { url: 'https://db.supabase.co', serviceRoleKey: 'service-key' },
    paths: { stateFile: null },
  };

  function createFakeGateway(phones = []) {
    return {
      enabled: true,
      recentCustomerPhones: vi.fn().mockResolvedValue({ phones }),
    };
  }

  beforeEach(() => {
    stateFile = path.join(os.tmpdir(), `test-state-killswitch-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    baseConfig.paths.stateFile = stateFile;
    stateManager = new StateManager({ stateFile });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
  });

  it('disabled: does not fetch customer phones via gateway', async () => {
    const gateway = createFakeGateway(['233541234567']);
    notifier = new Notifier({
      config: baseConfig,
      smsAdapter: new DryRunSmsAdapter(),
      stateManager,
      gatewayClient: gateway,
    });
    const customers = await notifier.getAffectedCustomers({ id: 'inc-1' });
    expect(customers).toEqual([]);
    expect(gateway.recentCustomerPhones).not.toHaveBeenCalled();
  });

  it('disabled: does not query Supabase for customer phones', async () => {
    const fromSpy = vi.fn();
    const supabaseClient = { from: fromSpy };
    notifier = new Notifier({
      config: baseConfig,
      smsAdapter: new DryRunSmsAdapter(),
      stateManager,
      supabaseClient,
    });
    const customers = await notifier.getAffectedCustomers({ id: 'inc-1' });
    expect(customers).toEqual([]);
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it('disabled: does not send customer SMS', async () => {
    const smsAdapter = new DryRunSmsAdapter();
    notifier = new Notifier({ config: baseConfig, smsAdapter, stateManager });
    const incident = stateManager.createIncident({ id: 'inc-disabled', trigger: 'home' });
    const customers = [{ phone: '233541234567', hash: 'hash-1' }];
    const results = await notifier.sendCustomerAlerts(incident, customers, 'down');
    expect(results).toEqual([]);
    expect(smsAdapter.getSentMessages().length).toBe(0);
  });

  it('disabled: admin SMS is unaffected', async () => {
    const smsAdapter = new DryRunSmsAdapter();
    notifier = new Notifier({ config: baseConfig, smsAdapter, stateManager });
    const incident = stateManager.createIncident({ id: 'inc-admin', trigger: 'home' });
    const results = await notifier.sendAdminAlert(incident, 'detected');
    expect(results.length).toBe(2);
    expect(results.every(r => r.success)).toBe(true);
  });
});
