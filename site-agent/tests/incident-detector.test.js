import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { IncidentDetector } from '../lib/incident-detector.js';
import { StateManager } from '../lib/state.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('IncidentDetector', () => {
  let detector;
  let stateManager;
  let stateFile;
  const config = {
    incident: {
      confirmationThreshold: 3,
      maxFixAttempts: 3,
    },
    paths: {
      stateFile,
    },
  };

  beforeEach(() => {
    stateFile = path.join(os.tmpdir(), `test-state-detector-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    config.paths.stateFile = stateFile;
    stateManager = new StateManager({ stateFile: config.paths.stateFile });
    stateManager.state.incidents = {};
    stateManager.state.failureCounts = {};
    stateManager.save();
    detector = new IncidentDetector({ config, stateManager });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
  });

  it('does not create incident on first failure', async () => {
    const results = [
      { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() },
    ];

    const incidents = await detector.processHealthResults(results);
    expect(incidents.length).toBe(0);
    expect(detector.getFailureCount('home')).toBe(1);
  });

  it('does not create incident on second failure', async () => {
    const results = [
      { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() },
      { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() },
    ];

    for (const r of results) {
      await detector.processHealthResults([r]);
    }

    expect(detector.getFailureCount('home')).toBe(2);
    const incidents = stateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(0);
  });

  it('creates incident on third consecutive failure (threshold)', async () => {
    const results = [
      { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() },
      { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() },
      { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() },
    ];

    for (const r of results) {
      await detector.processHealthResults([r]);
    }

    expect(detector.getFailureCount('home')).toBe(3);
    const incidents = stateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(1);
    expect(incidents[0].trigger).toBe('home');
    expect(incidents[0].status).toBe('confirmed');
    expect(incidents[0].consecutiveFailures).toBe(3);
    expect(incidents[0].severity).toBe('critical');
  });

  it('resets failure count on success', async () => {
    const failResult = { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() };
    const successResult = { name: 'home', success: true, critical: true, status: 200, error: null, timestamp: new Date().toISOString() };

    await detector.processHealthResults([failResult]);
    await detector.processHealthResults([failResult]);
    expect(detector.getFailureCount('home')).toBe(2);

    await detector.processHealthResults([successResult]);
    expect(detector.getFailureCount('home')).toBe(0);
  });

  it('creates separate incidents for different checks', async () => {
    const failHome = { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() };
    const failCheckout = { name: 'checkout', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() };

    for (let i = 0; i < 3; i++) {
      await detector.processHealthResults([failHome, failCheckout]);
    }

    const incidents = stateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(2);
    const triggers = incidents.map(i => i.trigger).sort();
    expect(triggers).toEqual(['checkout', 'home']);
  });

  it('sets severity to warning for non-critical failures', async () => {
    const results = [
      { name: 'shop', success: false, critical: false, status: 404, error: 'HTTP 404', timestamp: new Date().toISOString() },
      { name: 'shop', success: false, critical: false, status: 404, error: 'HTTP 404', timestamp: new Date().toISOString() },
      { name: 'shop', success: false, critical: false, status: 404, error: 'HTTP 404', timestamp: new Date().toISOString() },
    ];

    for (const r of results) {
      await detector.processHealthResults([r]);
    }

    const incidents = stateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(1);
    expect(incidents[0].severity).toBe('warning');
  });

  it('updates existing incident with new failure details', async () => {
    const failResult = { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() };

    for (let i = 0; i < 4; i++) {
      await detector.processHealthResults([failResult]);
    }

    const incidents = stateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(1);
    expect(incidents[0].consecutiveFailures).toBe(4);
    expect(incidents[0].lastFailure).toBeDefined();
  });

  it('resetFailureCount resets the counter', async () => {
    const failResult = { name: 'home', success: false, critical: true, status: 500, error: 'HTTP 500', timestamp: new Date().toISOString() };

    await detector.processHealthResults([failResult]);
    await detector.processHealthResults([failResult]);
    expect(detector.getFailureCount('home')).toBe(2);

    detector.resetFailureCount('home');
    expect(detector.getFailureCount('home')).toBe(0);
  });
});