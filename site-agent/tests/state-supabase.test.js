import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StateManager } from '../lib/state.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Fake @supabase/supabase-js client backed by in-memory maps.
// Implements exactly the surface StateManager uses:
//   from(table).select(...), from(...).insert(...), rpc(fn, args)
// and enforces the optimistic-locking contract of the
// site_agent_upsert_kv / site_agent_update_incident functions.
export function createFakeSupabase(seed = {}) {
  const kvRows = new Map();
  const incRows = new Map();
  for (const row of seed.kv || []) kvRows.set(row.key, { ...row });
  for (const row of seed.incidents || []) incRows.set(row.id, { ...row });

  const calls = { rpc: [], select: [], insert: [] };

  const builder = (table) => ({
    select() {
      calls.select.push(table);
      const data = table === 'site_agent_kv'
        ? [...kvRows.values()]
        : [...incRows.values()];
      return Promise.resolve({ data, error: null });
    },
    eq() { return this; },
    maybeSingle() { return Promise.resolve({ data: null, error: null }); },
    insert(payload) {
      calls.insert.push({ table, payload });
      if (table === 'site_agent_incidents' && incRows.has(payload.id)) {
        return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } });
      }
      if (table === 'site_agent_incidents') {
        incRows.set(payload.id, { id: payload.id, data: payload.data, version: payload.version ?? 1 });
      }
      return Promise.resolve({ data: null, error: null });
    },
  });

  return {
    calls,
    kvRows,
    incRows,
    from: (table) => builder(table),
    async rpc(fn, args) {
      calls.rpc.push({ fn, args });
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

describe('StateManager - Supabase backend', () => {
  let stateFile;
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-state-supabase-'));
    stateFile = path.join(tmpDir, `state-${process.pid}-${Date.now()}.json`);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('loads remote kv and incidents on initSupabase', async () => {
    const fake = createFakeSupabase({
      kv: [
        { key: 'failureCounts', value: { home: 2 }, version: 3 },
        { key: 'dailyCounters', value: { '2026-10-10': { smsCount: 4 } }, version: 1 },
      ],
      incidents: [
        { id: 'inc-1', data: { id: 'inc-1', trigger: 'home', status: 'confirmed' }, version: 2 },
      ],
    });
    const sm = new StateManager({ stateFile, supabaseClient: fake });

    await sm.initSupabase();

    expect(sm.state.failureCounts).toEqual({ home: 2 });
    expect(sm.state.dailyCounters['2026-10-10'].smsCount).toBe(4);
    expect(sm.state.incidents['inc-1'].status).toBe('confirmed');
    expect(sm.remoteVersions.get('kv:failureCounts')).toBe(3);
    expect(sm.remoteVersions.get('inc:inc-1')).toBe(2);
  });

  it('flush writes local changes to Supabase with optimistic locking', async () => {
    const fake = createFakeSupabase({
      kv: [{ key: 'failureCounts', value: {}, version: 1 }],
      incidents: [
        { id: 'inc-1', data: { id: 'inc-1', trigger: 'home', status: 'confirmed' }, version: 5 },
      ],
    });
    const sm = new StateManager({ stateFile, supabaseClient: fake });
    await sm.initSupabase();

    sm.incrementDailyCounter('smsCount', 1);
    sm.updateIncident('inc-1', { status: 'fixed' });
    await sm.flush();

    const kvCalls = fake.calls.rpc.filter(c => c.fn === 'site_agent_upsert_kv');
    expect(kvCalls.length).toBeGreaterThan(0);
    const incCall = fake.calls.rpc.find(c => c.fn === 'site_agent_update_incident');
    expect(incCall).toBeDefined();
    expect(incCall.args).toMatchObject({ p_id: 'inc-1', p_expected_version: 5 });
    expect(incCall.args.p_data.status).toBe('fixed');
    // Remote row now carries the update and a bumped version.
    expect(fake.incRows.get('inc-1').data.status).toBe('fixed');
    expect(fake.incRows.get('inc-1').version).toBe(6);
    // Nothing was written to the local file.
    expect(fs.existsSync(stateFile)).toBe(false);
  });

  it('inserts new incidents via insert when no remote version exists', async () => {
    const fake = createFakeSupabase({ kv: [], incidents: [] });
    const sm = new StateManager({ stateFile, supabaseClient: fake });

    sm.createIncident({ id: 'inc-new', trigger: 'shop' });
    await sm.flush();

    expect(fake.calls.insert.length).toBe(1);
    expect(fake.calls.insert[0].payload.id).toBe('inc-new');
    expect(fake.incRows.get('inc-new').data.trigger).toBe('shop');
  });

  it('retries once on a version conflict, then keeps local state', async () => {
    const fake = createFakeSupabase({
      kv: [{ key: 'failureCounts', value: { home: 1 }, version: 1 }],
      incidents: [
        { id: 'inc-1', data: { id: 'inc-1', trigger: 'home', status: 'confirmed' }, version: 1 },
      ],
    });
    const sm = new StateManager({ stateFile, supabaseClient: fake });
    await sm.initSupabase();

    // A second writer bumps the remote version behind our back.
    fake.incRows.get('inc-1').version = 99;

    sm.updateIncident('inc-1', { status: 'analyzed' });
    await sm.flush(); // first attempt conflicts, reloads, retries once

    // After the retry the remote row reflects our update at a fresh version.
    expect(fake.incRows.get('inc-1').data.status).toBe('analyzed');
    expect(fake.incRows.get('inc-1').version).toBe(100);
    // Local state keeps the same content.
    expect(sm.state.incidents['inc-1'].status).toBe('analyzed');
  });

  it('falls back to the local file when no Supabase client is given', () => {
    const sm = new StateManager({ stateFile, supabaseClient: null });
    sm.createIncident({ id: 'inc-file', trigger: 'cart' });
    sm.incrementDailyCounter('smsCount', 2);

    expect(fs.existsSync(stateFile)).toBe(true);

    const reloaded = new StateManager({ stateFile, supabaseClient: null });
    expect(reloaded.state.incidents['inc-file'].trigger).toBe('cart');
    expect(reloaded.getDailyCounter('smsCount')).toBe(2);
  });
});
