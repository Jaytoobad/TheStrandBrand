// site-agent/lib/incident-detector.js
// Detects and confirms incidents based on consecutive health check failures.

import { StateManager } from './state.js';

export class IncidentDetector {
  constructor({ config, stateManager }) {
    this.config = config;
    this.state = stateManager;
    this.threshold = config.incident.confirmationThreshold;
    this.failureCounts = this.loadFailureCounts();
  }

  loadFailureCounts() {
    const stored = this.state.state.failureCounts || {};
    const map = new Map();
    for (const [key, value] of Object.entries(stored)) {
      map.set(key, value);
    }
    return map;
  }

  saveFailureCounts() {
    const obj = {};
    for (const [key, value] of this.failureCounts.entries()) {
      obj[key] = value;
    }
    this.state.state.failureCounts = obj;
    this.state.save();
  }

  async processHealthResults(results) {
    const incidents = [];

    for (const result of results) {
      const key = result.name;
      const prevCount = this.failureCounts.get(key) || 0;

      if (result.success) {
        this.failureCounts.set(key, 0);
        this.saveFailureCounts();
        continue;
      }

      const newCount = prevCount + 1;
      this.failureCounts.set(key, newCount);
      this.saveFailureCounts();

      // Check if we've reached confirmation threshold
      if (newCount === this.threshold) {
        const incident = this.confirmIncident(result, newCount);
        incidents.push(incident);
      } else if (newCount > this.threshold) {
        // Update existing incident with latest failure
        await this.updateExistingIncident(key, result);
      }
    }

    return incidents;
  }

  confirmIncident(result, count) {
    const incidentId = `inc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const incident = this.state.createIncident({
      id: incidentId,
      trigger: result.name,
      triggerDetails: result,
      consecutiveFailures: count,
      status: 'confirmed',
      severity: result.critical ? 'critical' : 'warning',
      protectedArea: false, // Will be determined during analysis
    });
    return incident;
  }

  async updateExistingIncident(checkName, result) {
    // Find the most recent incident for this check
    const incidents = this.state.getRecentIncidents(20);
    const existing = incidents.find(i => i.trigger === checkName && ['confirmed', 'analyzing', 'fixing'].includes(i.status));
    if (existing) {
      this.state.updateIncident(existing.id, {
        consecutiveFailures: this.failureCounts.get(checkName),
        lastFailure: result,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  resetFailureCount(checkName) {
    this.failureCounts.set(checkName, 0);
    this.saveFailureCounts();
  }

  getFailureCount(checkName) {
    return this.failureCounts.get(checkName) || 0;
  }
}

export default IncidentDetector;