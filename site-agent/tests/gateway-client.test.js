// site-agent/tests/gateway-client.test.js
// Tests for the GatewayClient - uses fake fetch to simulate the Edge Function.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GatewayClient } from '../lib/gateway-client.js';

function createFakeFetch(handler) {
  return vi.fn(async (url, options) => {
    const body = options?.body ? JSON.parse(options.body) : {};
    const headers = options?.headers || {};
    const auth = headers['Authorization'] || headers['authorization'] || '';
    const res = await handler({ body, auth });
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      json: async () => res.data,
      text: async () => JSON.stringify(res.data),
    };
  });
}

describe('GatewayClient', () => {
  let client;
  let originalFetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    client = new GatewayClient({ baseUrl: 'https://test.supabase.co', token: 'test-token-123' });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('throws when not configured', async () => {
    const unconfigured = new GatewayClient({ baseUrl: '', token: '' });
    await expect(unconfigured.kvGet('test')).rejects.toThrow('Gateway not configured');
  });

  it('kvGet returns value and version', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 200,
      data: { value: { foo: 'bar' }, version: 5 },
    }));

    const result = await client.kvGet('failureCounts');
    expect(result).toEqual({ value: { foo: 'bar' }, version: 5 });
  });

  it('kvUpsert returns new version', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 200,
      data: { version: 6 },
    }));

    const result = await client.kvUpsert('failureCounts', { home: 1 }, 5);
    expect(result).toEqual({ version: 6 });
  });

  it('throws on 401 unauthorized', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 401,
      data: { error: 'Unauthorized' },
    }));

    await expect(client.kvGet('test')).rejects.toMatchObject({
      status: 401,
      code: 'Unauthorized',
    });
  });

  it('throws on 400 bad request', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 400,
      data: { error: 'Invalid key' },
    }));

    await expect(client.kvGet('test')).rejects.toMatchObject({
      status: 400,
      code: 'Invalid key',
    });
  });

  it('throws on 409 conflict with agent_state_conflict', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 409,
      data: { error: 'agent_state_conflict' },
    }));

    await expect(client.kvUpsert('test', {}, 1)).rejects.toMatchObject({
      status: 409,
      code: 'agent_state_conflict',
    });
  });

  it('incidentGet returns data and version', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 200,
      data: { data: { id: 'inc-1', trigger: 'home' }, version: 3 },
    }));

    const result = await client.incidentGet('inc-1');
    expect(result).toEqual({ data: { id: 'inc-1', trigger: 'home' }, version: 3 });
  });

  it('incidentList returns incidents array', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 200,
      data: { incidents: [{ id: 'inc-1', data: { trigger: 'home' }, version: 1 }] },
    }));

    const result = await client.incidentList('confirmed');
    expect(result.incidents).toHaveLength(1);
  });

  it('incidentCreate returns version 1', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 200,
      data: { version: 1 },
    }));

    const result = await client.incidentCreate({ id: 'inc-new', trigger: 'shop' });
    expect(result).toEqual({ version: 1 });
  });

  it('incidentUpdate returns new version', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 200,
      data: { version: 2 },
    }));

    const result = await client.incidentUpdate('inc-1', { status: 'fixed' }, 1);
    expect(result).toEqual({ version: 2 });
  });

  it('recentCustomerPhones returns deduplicated phone strings', async () => {
    global.fetch = createFakeFetch(async () => ({
      status: 200,
      data: { phones: ['233541234567', '233541987654'] },
    }));

    const result = await client.recentCustomerPhones(30, 100);
    expect(result.phones).toEqual(['233541234567', '233541987654']);
    expect(result.phones.every(p => typeof p === 'string')).toBe(true);
  });

  it('recentCustomerPhones respects days and limit caps', async () => {
    let capturedBody;
    global.fetch = createFakeFetch(async ({ body }) => {
      capturedBody = body;
      return { status: 200, data: { phones: [] } };
    });

    await client.recentCustomerPhones(30, 500);
    expect(capturedBody.days).toBe(30);
    expect(capturedBody.limit).toBe(500);
  });

  it('createGatewayClientFromEnv reads from process.env', async () => {
    process.env.SITE_AGENT_GATEWAY_URL = 'https://env.supabase.co';
    process.env.SITE_AGENT_GATEWAY_TOKEN = 'env-token-456';
    const { createGatewayClientFromEnv } = await import('../lib/gateway-client.js');
    const envClient = createGatewayClientFromEnv();
    expect(envClient.baseUrl).toBe('https://env.supabase.co');
    expect(envClient.token).toBe('env-token-456');
    expect(envClient.enabled).toBe(true);
    delete process.env.SITE_AGENT_GATEWAY_URL;
    delete process.env.SITE_AGENT_GATEWAY_TOKEN;
  });

  it('createGatewayClientFromEnv returns disabled client when env unset', async () => {
    const { createGatewayClientFromEnv } = await import('../lib/gateway-client.js');
    const envClient = createGatewayClientFromEnv();
    expect(envClient.enabled).toBe(false);
  });
});