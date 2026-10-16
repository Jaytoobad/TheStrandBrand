import { describe, it, expect } from 'vitest';
import { StateManager } from '../lib/state.js';

// Fake gateway enforcing the same optimistic-lock contract as the
// site-agent-gateway Edge Function (409 on stale expectedVersion).
function fakeGateway(seed = {}) {
  const kv = new Map(Object.entries(seed));
  const calls = [];
  const conflict = () => Object.assign(new Error('agent_state_conflict'), { status: 409, code: 'agent_state_conflict' });
  return {
    enabled: true,
    calls,
    async kvGet(key) {
      const r = kv.get(key);
      return r ? { value: r.value, version: r.version } : { value: null, version: 0 };
    },
    async kvUpsert(key, value, expected) {
      calls.push([key, expected]);
      const r = kv.get(key);
      const cur = r ? r.version : 0;
      if (cur !== expected) throw conflict();
      kv.set(key, { value, version: cur + 1 });
      return { version: cur + 1 };
    },
    async incidentList() { return { incidents: [] }; },
    async incidentCreate() { return { version: 1 }; },
    async incidentUpdate() { return { version: 2 }; },
  };
}

describe('StateManager via gateway', () => {
  it('loads remote values and versions so later writes do not conflict', async () => {
    const gw = fakeGateway({
      failureCounts: { value: { cart: 2 }, version: 3 },
      dailyCounters: { value: {}, version: 1 },
      rollbacks: { value: [], version: 1 },
    });
    const s = new StateManager({ stateFile: '/nonexistent/x.json', gatewayClient: gw });
    await s.initSupabase();
    expect(s.state.failureCounts).toEqual({ cart: 2 });
    s.state.failureCounts.cart = 3;
    s.dirty = true;
    await s.flush();
    expect(s.dirty).toBe(false);
    expect(gw.calls.find(([k]) => k === 'failureCounts')).toEqual(['failureCounts', 3]);
  });

  it('refreshes versions and retries after a conflict', async () => {
    const gw = fakeGateway({ failureCounts: { value: {}, version: 1 } });
    const s = new StateManager({ stateFile: '/nonexistent/x.json', gatewayClient: gw });
    // stale view: pretend we think version is 0
    s.dirty = true;
    await s.flush();
    expect(s.dirty).toBe(false);
  });
});
