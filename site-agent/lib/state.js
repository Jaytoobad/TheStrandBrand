// site-agent/lib/state.js
// Persistent state management for the agent.
// Tracks incidents, SMS sent status, daily caps, and AI costs.

import fs from 'fs';
import path from 'path';

export class StateManager {
  constructor({ stateFile }) {
    this.stateFile = stateFile;
    this.state = this.load();
  }

  load() {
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
      this.state.dailyCounters[today] = { smsCount: 0, aiCostUsd: 0, incidentsCount: 0 };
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