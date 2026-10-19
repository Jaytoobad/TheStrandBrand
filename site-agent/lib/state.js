// site-agent/lib/state.js
// Persistent state management for the agent.
// Tracks incidents, SMS sent status, daily caps, and AI costs.

import fs from 'fs';
import path from 'path';
import { createGatewayClientFromEnv } from './gateway-client.js';

// Keys stored in the site_agent_kv table (one row each).
const KV_KEYS = ['failureCounts', 'dailyCounters', 'rollbacks', 'lastCleanup'];

// Consecutive failed gateway flushes before alerting the admin, and the minimum
// silence between such alerts so we never spam. Override via env vars.
const FLUSH_FAILURE_THRESHOLD = Number(process.env.AGENT_FLUSH_FAILURE_THRESHOLD || 3);
const FLUSH_ALERT_COOLDOWN_MS = Number(process.env.AGENT_FLUSH_ALERT_COOLDOWN_MS || 24 * 60 * 60 * 1000);

export class StateManager {
  constructor({ stateFile, supabaseClient = null, gatewayClient = null,
    flushFailureThreshold = FLUSH_FAILURE_THRESHOLD,
    flushAlertCooldownMs = FLUSH_ALERT_COOLDOWN_MS } = {}) {
    this.stateFile = stateFile;
    this.supabase = supabaseClient;
    this.gateway = gatewayClient ?? createGatewayClientFromEnv();
    this.remoteVersions = new Map(); // 'kv:<key>' | 'inc:<id>' -> version
    this.dirty = false;
    this.flushFailureThreshold = flushFailureThreshold;
    this.flushAlertCooldownMs = flushAlertCooldownMs;
    this.flushFailureCount = 0;
    this.lastFlushFailureAt = null;
    this.lastFlushAlertAt = null;
    this.lastFlushError = null;
    this.state = this.load();
    this._loadFlushFailureState();
  }

  load() {
    if (this.gateway.enabled) {
      // Remote state is fetched asynchronously by initSupabase().
      // Start from a safe default so the first run is correct even
      // before the fetch resolves.
      return this.getDefaultState();
    }
    if (this.supabase) {
      // Legacy path (deprecated): direct Supabase client.
      // Kept for backward compatibility during transition.
      return this.getDefaultState();
    }
    try {
      if (fs.existsSync(this.stateFile)) {
        const content = fs.readFileSync(this.stateFile, 'utf-8');
        return JSON.parse(content);
      }
    } catch (e) {
      console.warn('Failed to load state file, starting fresh:', e.message);
    }
    return this.getDefaultState();
  }

  getDefaultState() {
    return {
      incidents: {},
      dailyCounters: {},
      failureCounts: {},
      lastCleanup: new Date().toISOString(),
      rollbacks: [], // { incidentId, deploymentId, timestamp }
    };
  }

  save() {
    if (this.gateway.enabled || this.supabase) {
      // Remote state: writes are pushed by flush().
      this.dirty = true;
      return;
    }
    try {
      const dir = path.dirname(this.stateFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2));
    } catch (e) {
      console.error('Failed to save state:', e.message);
    }
  }

  getTodayKey() {
    return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  }

  incrementDailyCounter(key, amount = 1) {
    const today = this.getTodayKey();
    if (!this.state.dailyCounters[today]) {
      this.state.dailyCounters[today] = { smsCount: 0, aiCostUsd: 0, incidentsCount: 0, aiCalls: 0 };
    }
    if (typeof this.state.dailyCounters[today][key] !== 'number') {
      this.state.dailyCounters[today][key] = 0;
    }
    this.state.dailyCounters[today][key] += amount;
    this.save();
  }

  getDailyCounter(key) {
    const today = this.getTodayKey();
    return this.state.dailyCounters[today]?.[key] || 0;
  }

  checkDailyCap(key, cap) {
    return this.getDailyCounter(key) < cap;
  }

  // ------------------------------------------------------------------
  // Gateway backend (preferred) and legacy Supabase backend.
  // initSupabase() must be awaited once after construction, before the
  // first read of remote state. flush() pushes local state to remote
  // with optimistic locking; on a stale-version conflict it reloads
  // remote state and retries once.
  // ------------------------------------------------------------------

  async initSupabase() {
    if (this.gateway.enabled) {
      await this.initGateway();
      return;
    }
    if (!this.supabase) return;

    const [kvRes, incRes] = await Promise.all([
      this.supabase.from('site_agent_kv').select('key, value, version'),
      this.supabase.from('site_agent_incidents').select('id, data, version'),
    ]);

    if (kvRes.error) {
      console.error('Failed to load agent kv state:', kvRes.error.message);
    } else {
      for (const row of kvRes.data || []) {
        this.remoteVersions.set(`kv:${row.key}`, row.version);
        if (KV_KEYS.includes(row.key) && row.value && typeof row.value === 'object') {
          this.state[row.key] = row.value;
        }
      }
    }

    if (incRes.error) {
      console.error('Failed to load agent incidents:', incRes.error.message);
    } else {
      for (const row of incRes.data || []) {
        this.remoteVersions.set(`inc:${row.id}`, row.version);
        if (row.data && typeof row.data === 'object') {
          this.state.incidents[row.id] = row.data;
        }
      }
    }
  }

  async initGateway() {
    try {
      const [kvResults, incRes] = await Promise.all([
        Promise.all(KV_KEYS.map((key) => this.gateway.kvGet(key))),
        this.gateway.incidentList(),
      ]);
      KV_KEYS.forEach((key, i) => {
        const row = kvResults[i];
        this.remoteVersions.set(`kv:${key}`, row?.version || 0);
        if (row?.value && typeof row.value === 'object') {
          this.state[key] = row.value;
        }
      });
      for (const row of incRes?.incidents || []) {
        this.remoteVersions.set(`inc:${row.id}`, row.version);
        if (row.data && typeof row.data === 'object') {
          this.state.incidents[row.id] = row.data;
        }
      }
    } catch (e) {
      console.error('Failed to load agent state via gateway:', e.message);
    }
  }

  // Refresh only the remote version stamps (no data merge). Used by the
  // conflict retry in flush(): our local state already contains the
  // changes we want to keep, so only the version numbers are re-read
  // before writing again.
  async refreshVersions() {
    if (this.gateway.enabled) {
      try {
        const [kvResults, incRes] = await Promise.all([
          Promise.all(KV_KEYS.map((key) => this.gateway.kvGet(key))),
          this.gateway.incidentList(),
        ]);
        KV_KEYS.forEach((key, i) => {
          this.remoteVersions.set(`kv:${key}`, kvResults[i]?.version || 0);
        });
        for (const row of incRes?.incidents || []) {
          this.remoteVersions.set(`inc:${row.id}`, row.version);
        }
      } catch (e) {
        console.error('Failed to refresh agent versions via gateway:', e.message);
      }
      return;
    }
    if (!this.supabase) return;

    const [kvRes, incRes] = await Promise.all([
      this.supabase.from('site_agent_kv').select('key, version'),
      this.supabase.from('site_agent_incidents').select('id, version'),
    ]);

    if (!kvRes.error) {
      for (const row of kvRes.data || []) {
        this.remoteVersions.set(`kv:${row.key}`, row.version);
      }
    }
    if (!incRes.error) {
      for (const row of incRes.data || []) {
        this.remoteVersions.set(`inc:${row.id}`, row.version);
      }
    }
  }

  async flush() {
    if (this.gateway.enabled) {
      await this.flushGateway();
      return;
    }
    if (!this.supabase || !this.dirty) return;
    try {
      await this.writeRemoteState();
      this.dirty = false;
    } catch (e) {
      const conflict = String(e?.message || '').includes('agent_state_conflict');
      if (conflict) {
        console.warn('Agent state conflict: reloading versions and retrying once');
        this.remoteVersions.clear();
        await this.refreshVersions();
        try {
          await this.writeRemoteState();
          this.dirty = false;
        } catch (e2) {
          console.error('Agent state write failed after retry:', e2.message);
        }
      } else {
        console.error('Failed to flush agent state:', e.message);
      }
    }
  }

  async flushGateway() {
    if (!this.dirty) return;
    const attempt = async () => {
      await this.writeGatewayState();
      this.dirty = false;
      this.recordFlushSuccess();
    };
    try {
      await attempt();
      return;
    } catch (e) {
      const conflict = e.status === 409 || String(e?.code || '').includes('agent_state_conflict');
      if (!conflict) {
        console.error('Failed to flush agent state via gateway:', e.message);
        this.recordFlushFailure(e);
        return;
      }
      // Conflict: reload remote versions and retry once.
      console.warn('Agent state conflict: reloading versions and retrying once');
      await this.refreshVersions();
      try {
        await attempt();
        return;
      } catch (e2) {
        console.error('Agent state write failed after retry:', e2.message);
        this.recordFlushFailure(e2);
      }
    }
  }

  _flushFailurePath() {
    return `${this.stateFile}.flush-failures`;
  }

  _loadFlushFailureState() {
    try {
      const data = JSON.parse(fs.readFileSync(this._flushFailurePath(), 'utf-8'));
      this.flushFailureCount = typeof data.count === 'number' ? data.count : 0;
      this.lastFlushAlertAt = data.lastAlertAt || null;
      this.lastFlushFailureAt = data.lastFailureAt || null;
    } catch {
      // No prior failure record yet; start fresh.
    }
  }

  _saveFlushFailureState() {
    try {
      const dir = path.dirname(this._flushFailurePath());
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this._flushFailurePath(), JSON.stringify({
        count: this.flushFailureCount,
        lastAlertAt: this.lastFlushAlertAt,
        lastFailureAt: this.lastFlushFailureAt,
      }, null, 2));
    } catch (e) {
      console.error('Failed to persist flush failure state:', e.message);
    }
  }

  // Persisted across runs so a failure survives a new process (each Actions run
  // is a fresh process and in-memory counters would otherwise reset).
  recordFlushFailure(error) {
    this.flushFailureCount += 1;
    this.lastFlushFailureAt = new Date().toISOString();
    this.lastFlushError = error ? String(error.message || error) : null;
    this._saveFlushFailureState();
  }

  recordFlushSuccess() {
    if (this.flushFailureCount === 0 && !this.lastFlushAlertAt) return;
    this.flushFailureCount = 0;
    this._saveFlushFailureState();
  }

  shouldFlushAlert() {
    if (this.flushFailureCount < this.flushFailureThreshold) return false;
    if (!this.lastFlushAlertAt) return true;
    return Date.now() - new Date(this.lastFlushAlertAt).getTime() >= this.flushAlertCooldownMs;
  }

  markFlushAlertSent() {
    this.lastFlushAlertAt = new Date().toISOString();
    this._saveFlushFailureState();
  }

  getFlushFailureInfo() {
    return {
      consecutiveFailures: this.flushFailureCount,
      threshold: this.flushFailureThreshold,
      lastError: this.lastFlushError,
      lastFailureAt: this.lastFlushFailureAt,
      lastAlertAt: this.lastFlushAlertAt,
      shouldAlert: this.shouldFlushAlert(),
    };
  }

  async writeRemoteState() {
    // KV rows first (failure counts, daily counters, rollbacks).
    for (const key of KV_KEYS) {
      const expected = this.remoteVersions.get(`kv:${key}`) || 0;
      const { data, error } = await this.supabase.rpc('site_agent_upsert_kv', {
        p_key: key,
        p_value: this.state[key],
        p_expected_version: expected,
      });
      if (error) throw error;
      this.remoteVersions.set(`kv:${key}`, data);
    }

    // Incident rows.
    for (const [id, incident] of Object.entries(this.state.incidents)) {
      const expected = this.remoteVersions.get(`inc:${id}`) || 0;
      if (expected === 0) {
        const { error } = await this.supabase
          .from('site_agent_incidents')
          .insert({ id, data: incident, version: 1 });
        if (error) {
          const { data: existing } = await this.supabase
            .from('site_agent_incidents')
            .select('version')
            .eq('id', id)
            .maybeSingle();
          if (existing) {
            this.remoteVersions.set(`inc:${id}`, existing.version);
            throw new Error('agent_state_conflict incident ' + id);
          }
          throw error;
        }
        this.remoteVersions.set(`inc:${id}`, 1);
      } else {
        const { data, error } = await this.supabase.rpc('site_agent_update_incident', {
          p_id: id,
          p_data: incident,
          p_expected_version: expected,
        });
        if (error) throw error;
        this.remoteVersions.set(`inc:${id}`, data);
      }
    }
  }

  async writeGatewayState() {
    // KV rows first (failure counts, daily counters, rollbacks, lastCleanup).
    for (const key of KV_KEYS) {
      const expected = this.remoteVersions.get(`kv:${key}`) || 0;
      const res = await this.gateway.kvUpsert(key, this.state[key], expected);
      this.remoteVersions.set(`kv:${key}`, res.version);
    }

    // Incident rows.
    for (const [id, incident] of Object.entries(this.state.incidents)) {
      const expected = this.remoteVersions.get(`inc:${id}`) || 0;
      if (expected === 0) {
        const res = await this.gateway.incidentCreate({ id, ...incident });
        this.remoteVersions.set(`inc:${id}`, res.version);
      } else {
        const res = await this.gateway.incidentUpdate(id, incident, expected);
        this.remoteVersions.set(`inc:${id}`, res.version);
      }
    }
  }

  // Incident tracking
  createIncident(incident) {
    const id = incident.id || `inc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();
    this.state.incidents[id] = {
      ...incident,
      id,
      status: incident.status || 'detected',
      createdAt: incident.createdAt || now,
      updatedAt: now,
      smsSent: { admin: [], customer: { down: [], fixed: [] } },
      fixAttempts: 0,
      analysis: null,
    };
    this.incrementDailyCounter('incidentsCount');
    this.save();
    return this.state.incidents[id];
  }

  updateIncident(id, updates) {
    if (!this.state.incidents[id]) return null;
    this.state.incidents[id] = { ...this.state.incidents[id], ...updates, updatedAt: new Date().toISOString() };
    this.save();
    return this.state.incidents[id];
  }

  getIncident(id) {
    return this.state.incidents[id] || null;
  }

  getRecentIncidents(limit = 10) {
    return Object.values(this.state.incidents)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit);
  }

  // SMS tracking
  markAdminSmsSent(incidentId, phoneType) {
    const inc = this.state.incidents[incidentId];
    if (inc && !inc.smsSent.admin.includes(phoneType)) {
      inc.smsSent.admin.push(phoneType);
      this.save();
    }
  }

  markCustomerSmsSent(incidentId, type, recipientHash) {
    const inc = this.state.incidents[incidentId];
    if (inc && !inc.smsSent.customer[type].includes(recipientHash)) {
      inc.smsSent.customer[type].push(recipientHash);
      this.save();
    }
  }

  wasAdminSmsSent(incidentId, phoneType) {
    const inc = this.state.incidents[incidentId];
    return inc?.smsSent?.admin?.includes(phoneType) || false;
  }

  wasCustomerSmsSent(incidentId, type, recipientHash) {
    const inc = this.state.incidents[incidentId];
    return inc?.smsSent?.customer?.[type]?.includes(recipientHash) || false;
  }

  // AI cost tracking
  addAiCost(usd) {
    this.incrementDailyCounter('aiCostUsd', usd);
  }

  getAiCostToday() {
    return this.getDailyCounter('aiCostUsd');
  }

  checkAiCostCap(capUsd) {
    return this.getAiCostToday() < capUsd;
  }

  // Hard cap on the number of AI analysis calls per day, independent of cost.
  // A free-tier model that errors out on every call would otherwise spin forever.
  incrementAiCall() {
    this.incrementDailyCounter('aiCalls');
  }

  getAiCallsToday() {
    return this.getDailyCounter('aiCalls');
  }

  checkAiCallCap(cap) {
    return this.getAiCallsToday() < cap;
  }

  // Rollback tracking
  recordRollback(incidentId, deploymentId) {
    const now = new Date().toISOString();
    this.state.rollbacks.push({ incidentId, deploymentId, timestamp: now });
    this.save();
  }

  getRecentRollbacks(hours = 1) {
    const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
    return this.state.rollbacks.filter(r => new Date(r.timestamp) > cutoff);
  }
}

export default StateManager;