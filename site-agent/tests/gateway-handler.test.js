// site-agent/tests/gateway-handler.test.js
// Tests for the site-agent-gateway Edge Function handler logic.
// Tests the validation, auth, and routing without deploying.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createClient } from '@supabase/supabase-js';

// Fake Supabase client for testing the handler logic
function createFakeSupabase(seed = {}) {
  const kvRows = new Map();
  const incRows = new Map();
  const orderRows = seed.orders || [];
  for (const row of seed.kv || []) kvRows.set(row.key, { ...row });
  for (const row of seed.incidents || []) incRows.set(row.id, { ...row });

  return {
    kvRows,
    incRows,
    orderRows,
    from(table) {
      if (table === 'site_agent_kv') {
        return {
          select() {
            return {
              eq(key, val) {
                const row = kvRows.get(val);
                return {
                  maybeSingle() {
                    return Promise.resolve(row ? { data: row, error: null } : { data: null, error: null });
                  },
                };
              },
            };
          },
          insert(payload) {
            if (kvRows.has(payload.key)) {
              return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } });
            }
            kvRows.set(payload.key, { key: payload.key, value: payload.value, version: payload.version ?? 1 });
            return Promise.resolve({ data: null, error: null });
          },
        };
      }
      if (table === 'site_agent_incidents') {
        const buildOrder = (data) => ({
          eq(field, val) {
            if (field === 'data->>status') {
              const filtered = data.filter(r => r.data?.status === val);
              return Promise.resolve({ data: filtered, error: null });
            }
            return Promise.resolve({ data: [], error: null });
          },
          then(onFulfilled) {
            return Promise.resolve({ data, error: null }).then(onFulfilled);
          },
        });
        return {
          select() {
            return {
              eq(field, val) {
                if (field === 'id') {
                  const row = incRows.get(val);
                  return {
                    maybeSingle() {
                      return Promise.resolve(row ? { data: row, error: null } : { data: null, error: null });
                    },
                  };
                }
                return {
                  order() { return Promise.resolve({ data: [], error: null }); },
                };
              },
              order() {
                return buildOrder([...incRows.values()]);
              },
            };
          },
          insert(payload) {
            if (incRows.has(payload.id)) {
              return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } });
            }
            incRows.set(payload.id, { id: payload.id, data: payload.data, version: payload.version ?? 1 });
            return Promise.resolve({ data: null, error: null });
          },
        };
      }
      if (table === 'orders') {
        return {
          select() {
            return {
              eq() {
                return {
                  gte() {
                    return {
                      limit(n) {
                        return Promise.resolve({ data: orderRows.slice(0, n), error: null });
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }
      return { select: () => ({ eq: () => ({ gte: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }) };
    },
    async rpc(fn, args) {
      if (fn === 'site_agent_upsert_kv') {
        const row = kvRows.get(args.p_key);
        if (!row) {
          if (args.p_expected_version !== 0) {
            return { data: null, error: { code: 'P0001', message: `agent_state_conflict kv ${args.p_key}` } };
          }
          kvRows.set(args.p_key, { key: args.p_key, value: args.p_value, version: 1 });
          return { data: 1, error: null };
        }
        if (row.version !== args.p_expected_version) {
          return { data: null, error: { code: 'P0001', message: `agent_state_conflict kv ${args.p_key}` } };
        }
        row.value = args.p_value;
        row.version += 1;
        return { data: row.version, error: null };
      }
      if (fn === 'site_agent_update_incident') {
        const row = incRows.get(args.p_id);
        if (!row || row.version !== args.p_expected_version) {
          return { data: null, error: { code: 'P0001', message: `agent_state_conflict incident ${args.p_id}` } };
        }
        row.data = args.p_data;
        row.version += 1;
        return { data: row.version, error: null };
      }
      return { data: null, error: { message: `unknown rpc ${fn}` } };
    },
  };
}

// Key validation logic from the handler
const KEY_PATTERN = /^[a-zA-Z0-9_:-]{1,64}$/;

function validateKey(key) {
  return typeof key === 'string' && KEY_PATTERN.test(key);
}

function validateDaysLimit(days, limit) {
  const d = Number(days);
  const l = Number(limit);
  if (!Number.isInteger(d) || d < 1 || d > 30) return null;
  if (!Number.isInteger(l) || l < 1 || l > 500) return null;
  return { days: d, limit: l };
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

describe('Gateway handler validation', () => {
  describe('validateKey', () => {
    it('accepts valid keys', () => {
      expect(validateKey('failureCounts')).toBe(true);
      expect(validateKey('dailyCounters')).toBe(true);
      expect(validateKey('rollbacks')).toBe(true);
      expect(validateKey('lastCleanup')).toBe(true);
      expect(validateKey('inc-123')).toBe(true);
      expect(validateKey('inc_abc_123')).toBe(true);
      expect(validateKey('a:b-c_d')).toBe(true);
    });

    it('rejects invalid keys', () => {
      expect(validateKey('')).toBe(false);
      expect(validateKey('with spaces')).toBe(false);
      expect(validateKey('special!chars')).toBe(false);
      expect(validateKey('a'.repeat(65))).toBe(false); // too long
      expect(validateKey(null)).toBe(false);
      expect(validateKey(123)).toBe(false);
    });
  });

  describe('validateDaysLimit', () => {
    it('accepts valid days and limit', () => {
      expect(validateDaysLimit(1, 1)).toEqual({ days: 1, limit: 1 });
      expect(validateDaysLimit(30, 500)).toEqual({ days: 30, limit: 500 });
      expect(validateDaysLimit('15', '100')).toEqual({ days: 15, limit: 100 });
    });

    it('rejects out of range days', () => {
      expect(validateDaysLimit(0, 10)).toBeNull();
      expect(validateDaysLimit(31, 10)).toBeNull();
      expect(validateDaysLimit(-1, 10)).toBeNull();
      expect(validateDaysLimit(1.5, 10)).toBeNull();
    });

    it('rejects out of range limit', () => {
      expect(validateDaysLimit(10, 0)).toBeNull();
      expect(validateDaysLimit(10, 501)).toBeNull();
      expect(validateDaysLimit(10, -1)).toBeNull();
      expect(validateDaysLimit(10, 1.5)).toBeNull();
    });

    it('rejects non-numeric', () => {
      expect(validateDaysLimit('abc', 10)).toBeNull();
      expect(validateDaysLimit(10, 'xyz')).toBeNull();
    });
  });

  describe('constantTimeEqual', () => {
    it('returns true for equal strings', () => {
      expect(constantTimeEqual('abc', 'abc')).toBe(true);
      expect(constantTimeEqual('', '')).toBe(true);
      expect(constantTimeEqual('a'.repeat(100), 'a'.repeat(100))).toBe(true);
    });

    it('returns false for different strings', () => {
      expect(constantTimeEqual('abc', 'abd')).toBe(false);
      expect(constantTimeEqual('abc', 'abcd')).toBe(false);
      expect(constantTimeEqual('abc', 'ABC')).toBe(false);
    });
  });
});

describe('Gateway handler actions', () => {
  let fakeSupabase;
  const GATEWAY_TOKEN = 'test-gateway-token-123';

  beforeEach(() => {
    fakeSupabase = createFakeSupabase({
      kv: [
        { key: 'failureCounts', value: { home: 2 }, version: 3 },
        { key: 'dailyCounters', value: { '2026-10-10': { smsCount: 4 } }, version: 1 },
      ],
      incidents: [
        { id: 'inc-1', data: { id: 'inc-1', trigger: 'home', status: 'confirmed' }, version: 2 },
      ],
      orders: [
        { customer_phone: '233541234567' },
        { customer_phone: '233541234567' }, // duplicate
        { customer_phone: '233541987654' },
      ],
    });
  });

  // Simulate the handler logic for each action
  async function handleRequest(action, body, token = GATEWAY_TOKEN) {
    // Auth check
    if (!token || !constantTimeEqual(token, GATEWAY_TOKEN)) {
      return { status: 401, data: { error: 'Unauthorized' } };
    }

    try {
      switch (action) {
        case 'kv_get': {
          const key = body.key;
          if (!validateKey(key)) return { status: 400, data: { error: 'Invalid key' } };
          const { data, error } = await fakeSupabase
            .from('site_agent_kv')
            .select('value, version')
            .eq('key', key)
            .maybeSingle();
          if (error) throw error;
          if (!data) return { status: 200, data: { value: null, version: 0 } };
          return { status: 200, data: { value: data.value, version: data.version } };
        }

        case 'kv_upsert': {
          const key = body.key;
          const value = body.value;
          const expectedVersion = body.expectedVersion;
          if (!validateKey(key)) return { status: 400, data: { error: 'Invalid key' } };
          // value jsonb NOT NULL accepts any non-null JSON; only undefined/null are rejected.
          if (value === undefined || value === null) return { status: 400, data: { error: 'Invalid value' } };
          if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 0) return { status: 400, data: { error: 'Invalid expectedVersion' } };
          const { data, error } = await fakeSupabase.rpc('site_agent_upsert_kv', {
            p_key: key,
            p_value: value,
            p_expected_version: expectedVersion,
          });
          if (error) {
            if (error.message.includes('agent_state_conflict')) return { status: 409, data: { error: 'agent_state_conflict' } };
            throw error;
          }
          return { status: 200, data: { version: data } };
        }

        case 'incident_get': {
          const id = body.id;
          if (typeof id !== 'string' || !id) return { status: 400, data: { error: 'Invalid id' } };
          if (!validateKey(id)) return { status: 400, data: { error: 'Invalid id' } };
          const { data, error } = await fakeSupabase
            .from('site_agent_incidents')
            .select('data, version')
            .eq('id', id)
            .maybeSingle();
          if (error) throw error;
          if (!data) return { status: 200, data: { data: null, version: 0 } };
          return { status: 200, data: { data: data.data, version: data.version } };
        }

        case 'incident_list': {
          const status = body.status;
          if (status !== undefined && (typeof status !== 'string' || !status)) return { status: 400, data: { error: 'Invalid status' } };
          let query = fakeSupabase.from('site_agent_incidents').select('id, data, version, created_at, updated_at').order('created_at', { ascending: false });
          if (status) query = query.eq('data->>status', status);
          const { data, error } = await query;
          if (error) throw error;
          return { status: 200, data: { incidents: data || [] } };
        }

        case 'incident_create': {
          const data = body.data;
          if (!data || typeof data !== 'object') return { status: 400, data: { error: 'Invalid data' } };
          if (typeof data.id !== 'string' || !data.id) return { status: 400, data: { error: 'Missing id' } };
          if (!validateKey(data.id)) return { status: 400, data: { error: 'Invalid id' } };
          const { error } = await fakeSupabase
            .from('site_agent_incidents')
            .insert({ id: data.id, data, version: 1 });
          if (error) {
            if (error.code === '23505') return { status: 409, data: { error: 'agent_state_conflict' } };
            throw error;
          }
          return { status: 200, data: { version: 1 } };
        }

        case 'incident_update': {
          const id = body.id;
          const data = body.data;
          const expectedVersion = body.expectedVersion;
          if (typeof id !== 'string' || !id) return { status: 400, data: { error: 'Invalid id' } };
          if (!validateKey(id)) return { status: 400, data: { error: 'Invalid id' } };
          if (!data || typeof data !== 'object') return { status: 400, data: { error: 'Invalid data' } };
          if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1) return { status: 400, data: { error: 'Invalid expectedVersion' } };
          const { data: version, error } = await fakeSupabase.rpc('site_agent_update_incident', {
            p_id: id,
            p_data: data,
            p_expected_version: expectedVersion,
          });
          if (error) {
            if (error.message.includes('agent_state_conflict')) return { status: 409, data: { error: 'agent_state_conflict' } };
            throw error;
          }
          return { status: 200, data: { version } };
        }

        case 'recent_customer_phones': {
          const validated = validateDaysLimit(body.days, body.limit);
          if (!validated) return { status: 400, data: { error: 'Invalid days or limit (days 1-30, limit 1-500)' } };
          const { days, limit } = validated;
          const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
          const { data, error } = await fakeSupabase
            .from('orders')
            .select('customer_phone')
            .eq('status', 'paid')
            .gte('created_at', cutoff)
            .limit(limit);
          if (error) throw error;
          const seen = new Set();
          const phones = [];
          for (const row of data || []) {
            const phone = String(row.customer_phone || '').trim();
            if (phone && !seen.has(phone)) {
              seen.add(phone);
              phones.push(phone);
            }
          }
          return { status: 200, data: { phones } };
        }

        default:
          return { status: 400, data: { error: 'Unknown action' } };
      }
    } catch (err) {
      return { status: 500, data: { error: 'Internal server error' } };
    }
  }

  it('returns 401 without token', async () => {
    const res = await handleRequest('kv_get', { key: 'failureCounts' }, '');
    expect(res.status).toBe(401);
    expect(res.data.error).toBe('Unauthorized');
  });

  it('returns 401 with wrong token', async () => {
    const res = await handleRequest('kv_get', { key: 'failureCounts' }, 'wrong-token');
    expect(res.status).toBe(401);
    expect(res.data.error).toBe('Unauthorized');
  });

  it('returns 400 for unknown action', async () => {
    const res = await handleRequest('unknown_action', {}, GATEWAY_TOKEN);
    expect(res.status).toBe(400);
    expect(res.data.error).toBe('Unknown action');
  });

  it('returns 400 for missing action', async () => {
    // This is handled at the entry point, but we test the switch default
    const res = await handleRequest('', {}, GATEWAY_TOKEN);
    expect(res.status).toBe(400);
    expect(res.data.error).toBe('Unknown action');
  });

  describe('kv_get', () => {
    it('returns value and version for existing key', async () => {
      const res = await handleRequest('kv_get', { key: 'failureCounts' }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.value).toEqual({ home: 2 });
      expect(res.data.version).toBe(3);
    });

    it('returns null value and version 0 for missing key', async () => {
      const res = await handleRequest('kv_get', { key: 'nonexistent' }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.value).toBeNull();
      expect(res.data.version).toBe(0);
    });

    it('returns 400 for invalid key format', async () => {
      const res = await handleRequest('kv_get', { key: 'INVALID KEY' }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid key');
    });
  });

  describe('kv_upsert', () => {
    it('upserts new key with expectedVersion 0', async () => {
      const res = await handleRequest('kv_upsert', { key: 'newKey', value: { foo: 'bar' }, expectedVersion: 0 }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.version).toBe(1);
      expect(fakeSupabase.kvRows.get('newKey').value).toEqual({ foo: 'bar' });
    });

    it('updates existing key with correct version', async () => {
      const res = await handleRequest('kv_upsert', { key: 'failureCounts', value: { home: 5 }, expectedVersion: 3 }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.version).toBe(4);
      expect(fakeSupabase.kvRows.get('failureCounts').value).toEqual({ home: 5 });
    });

    it('returns 409 on version conflict', async () => {
      const res = await handleRequest('kv_upsert', { key: 'failureCounts', value: { home: 5 }, expectedVersion: 999 }, GATEWAY_TOKEN);
      expect(res.status).toBe(409);
      expect(res.data.error).toBe('agent_state_conflict');
    });

    it('returns 400 for invalid key', async () => {
      const res = await handleRequest('kv_upsert', { key: 'INVALID KEY', value: {}, expectedVersion: 0 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid key');
    });

    it('returns 400 for null value (jsonb column is NOT NULL)', async () => {
      const res = await handleRequest('kv_upsert', { key: 'test', value: null, expectedVersion: 0 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid value');
    });

    it('returns 400 for undefined value', async () => {
      const res = await handleRequest('kv_upsert', { key: 'test', value: undefined, expectedVersion: 0 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid value');
    });

    it('accepts scalar JSON values (string/number/boolean) for kv_upsert', async () => {
      const scalarCases = [
        { key: 'scalarStr', value: '2026-10-19T00:00:00Z' },
        { key: 'scalarNum', value: 7 },
        { key: 'scalarBool', value: true },
      ];
      for (const c of scalarCases) {
        const res = await handleRequest('kv_upsert', { ...c, expectedVersion: 0 }, GATEWAY_TOKEN);
        expect(res.status).toBe(200);
        expect(res.data.version).toBe(1);
        expect(fakeSupabase.kvRows.get(c.key).value).toBe(c.value);
      }
    });

    it('returns 400 for invalid expectedVersion', async () => {
      const res = await handleRequest('kv_upsert', { key: 'test', value: {}, expectedVersion: -1 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid expectedVersion');
    });
  });

  describe('incident_get', () => {
    it('returns incident data and version', async () => {
      const res = await handleRequest('incident_get', { id: 'inc-1' }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.data.trigger).toBe('home');
      expect(res.data.version).toBe(2);
    });

    it('returns null for missing incident', async () => {
      const res = await handleRequest('incident_get', { id: 'missing' }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.data).toBeNull();
      expect(res.data.version).toBe(0);
    });

    it('returns 400 for invalid id', async () => {
      const res = await handleRequest('incident_get', { id: 'INVALID ID' }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid id');
    });
  });

  describe('incident_list', () => {
    it('returns all incidents when no status filter', async () => {
      const res = await handleRequest('incident_list', {}, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.incidents).toHaveLength(1);
    });

    it('filters by status', async () => {
      const res = await handleRequest('incident_list', { status: 'confirmed' }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.incidents).toHaveLength(1);
      expect(res.data.incidents[0].data.status).toBe('confirmed');
    });

    it('returns 400 for invalid status', async () => {
      const res = await handleRequest('incident_list', { status: '' }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid status');
    });
  });

  describe('incident_create', () => {
    it('creates new incident', async () => {
      const res = await handleRequest('incident_create', { data: { id: 'inc-new', trigger: 'shop', status: 'detected' } }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.version).toBe(1);
      expect(fakeSupabase.incRows.has('inc-new')).toBe(true);
    });

    it('returns 409 on duplicate id', async () => {
      const res = await handleRequest('incident_create', { data: { id: 'inc-1', trigger: 'shop' } }, GATEWAY_TOKEN);
      expect(res.status).toBe(409);
      expect(res.data.error).toBe('agent_state_conflict');
    });

    it('returns 400 for missing id', async () => {
      const res = await handleRequest('incident_create', { data: { trigger: 'shop' } }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Missing id');
    });

    it('returns 400 for invalid id format', async () => {
      const res = await handleRequest('incident_create', { data: { id: 'INVALID ID', trigger: 'shop' } }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid id');
    });
  });

  describe('incident_update', () => {
    it('updates incident with correct version', async () => {
      const res = await handleRequest('incident_update', { id: 'inc-1', data: { status: 'fixed' }, expectedVersion: 2 }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.version).toBe(3);
      expect(fakeSupabase.incRows.get('inc-1').data.status).toBe('fixed');
    });

    it('returns 409 on version conflict', async () => {
      const res = await handleRequest('incident_update', { id: 'inc-1', data: { status: 'fixed' }, expectedVersion: 999 }, GATEWAY_TOKEN);
      expect(res.status).toBe(409);
      expect(res.data.error).toBe('agent_state_conflict');
    });

    it('returns 400 for invalid expectedVersion', async () => {
      const res = await handleRequest('incident_update', { id: 'inc-1', data: { status: 'fixed' }, expectedVersion: 0 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid expectedVersion');
    });
  });

  describe('recent_customer_phones', () => {
    it('returns deduplicated phone strings', async () => {
      const res = await handleRequest('recent_customer_phones', { days: 30, limit: 100 }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
      expect(res.data.phones).toEqual(['233541234567', '233541987654']);
      expect(res.data.phones.every(p => typeof p === 'string')).toBe(true);
    });

    it('respects days and limit caps', async () => {
      const res = await handleRequest('recent_customer_phones', { days: 30, limit: 500 }, GATEWAY_TOKEN);
      expect(res.status).toBe(200);
    });

    it('returns 400 for days > 30', async () => {
      const res = await handleRequest('recent_customer_phones', { days: 31, limit: 100 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid days or limit (days 1-30, limit 1-500)');
    });

    it('returns 400 for limit > 500', async () => {
      const res = await handleRequest('recent_customer_phones', { days: 30, limit: 501 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
      expect(res.data.error).toBe('Invalid days or limit (days 1-30, limit 1-500)');
    });

    it('returns 400 for non-integer days', async () => {
      const res = await handleRequest('recent_customer_phones', { days: 1.5, limit: 100 }, GATEWAY_TOKEN);
      expect(res.status).toBe(400);
    });
  });
});