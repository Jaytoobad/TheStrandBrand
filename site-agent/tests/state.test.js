import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StateManager } from '../lib/state.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('StateManager', () => {
  let stateManager;
  let TEST_STATE_FILE;

  beforeEach(() => {
    TEST_STATE_FILE = path.join(os.tmpdir(), `test-state-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    stateManager = new StateManager({ stateFile: TEST_STATE_FILE });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (fs.existsSync(TEST_STATE_FILE)) fs.unlinkSync(TEST_STATE_FILE);
  });

  it('creates default state on init', () => {
    expect(stateManager.state.incidents).toEqual({});
    expect(stateManager.state.dailyCounters).toEqual({});
    expect(stateManager.state.lastCleanup).toBeDefined();
  });

  it('createIncident adds incident with all fields', () => {
    const incident = stateManager.createIncident({
      id: 'inc-test-123',
      trigger: 'home',
      status: 'detected',
      severity: 'critical',
    });

    expect(incident.id).toBe('inc-test-123');
    expect(incident.trigger).toBe('home');
    expect(incident.status).toBe('detected');
    expect(incident.severity).toBe('critical');
    expect(incident.createdAt).toBeDefined();
    expect(incident.updatedAt).toBeDefined();
    expect(incident.smsSent).toEqual({ admin: [], customer: { down: [], fixed: [] } });
    expect(incident.fixAttempts).toBe(0);
    expect(incident.analysis).toBeNull();
  });

  it('updateIncident updates fields and timestamp', () => {
    vi.useFakeTimers();
    const startTime = new Date('2024-01-01T00:00:00Z');
    vi.setSystemTime(startTime);

    stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });

    vi.setSystemTime(new Date(startTime.getTime() + 1000));
    const updated = stateManager.updateIncident('inc-test-123', { status: 'confirmed', severity: 'critical' });

    vi.useRealTimers();

    expect(updated.status).toBe('confirmed');
    expect(updated.severity).toBe('critical');
    expect(updated.updatedAt).not.toBe(updated.createdAt);
  });

  it('getIncident returns incident by id', () => {
    stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
    const incident = stateManager.getIncident('inc-test-123');
    expect(incident).not.toBeNull();
    expect(incident.trigger).toBe('home');
  });

  it('getIncident returns null for unknown id', () => {
    const incident = stateManager.getIncident('unknown');
    expect(incident).toBeNull();
  });

  it('getRecentIncidents returns sorted by createdAt descending', () => {
    stateManager.createIncident({ id: 'inc-1', trigger: 'home', createdAt: '2024-01-01T00:00:00Z' });
    stateManager.createIncident({ id: 'inc-2', trigger: 'shop', createdAt: '2024-01-02T00:00:00Z' });
    stateManager.createIncident({ id: 'inc-3', trigger: 'cart', createdAt: '2024-01-03T00:00:00Z' });

    const recent = stateManager.getRecentIncidents(2);
    expect(recent.length).toBe(2);
    expect(recent[0].id).toBe('inc-3');
    expect(recent[1].id).toBe('inc-2');
  });

  it('incrementDailyCounter increments counter for today', () => {
    stateManager.incrementDailyCounter('smsCount', 5);
    const today = stateManager.getTodayKey();
    expect(stateManager.state.dailyCounters[today].smsCount).toBe(5);
  });

  it('getDailyCounter returns counter value', () => {
    stateManager.incrementDailyCounter('aiCostUsd', 1.5);
    expect(stateManager.getDailyCounter('aiCostUsd')).toBe(1.5);
  });

  it('checkDailyCap returns true when under cap', () => {
    stateManager.incrementDailyCounter('smsCount', 10);
    expect(stateManager.checkDailyCap('smsCount', 100)).toBe(true);
  });

  it('checkDailyCap returns false when at or over cap', () => {
    stateManager.incrementDailyCounter('smsCount', 100);
    expect(stateManager.checkDailyCap('smsCount', 100)).toBe(false);
    expect(stateManager.checkDailyCap('smsCount', 50)).toBe(false);
  });

  it('markAdminSmsSent tracks sent SMS with deduplication', () => {
    stateManager.createIncident({ id: 'inc-test-123' });
    stateManager.markAdminSmsSent('inc-test-123', 'primary-detected');
    stateManager.markAdminSmsSent('inc-test-123', 'primary-detected'); // duplicate

    const incident = stateManager.getIncident('inc-test-123');
    expect(incident.smsSent.admin).toHaveLength(1);
    expect(incident.smsSent.admin[0]).toBe('primary-detected');
  });

  it('wasAdminSmsSent returns true if sent', () => {
    stateManager.createIncident({ id: 'inc-test-123' });
    stateManager.markAdminSmsSent('inc-test-123', 'primary-detected');
    expect(stateManager.wasAdminSmsSent('inc-test-123', 'primary-detected')).toBe(true);
    expect(stateManager.wasAdminSmsSent('inc-test-123', 'alternate-detected')).toBe(false);
  });

  it('markCustomerSmsSent tracks customer SMS with hash', () => {
    stateManager.createIncident({ id: 'inc-test-123' });
    stateManager.markCustomerSmsSent('inc-test-123', 'down', 'hash123');
    stateManager.markCustomerSmsSent('inc-test-123', 'down', 'hash123'); // duplicate

    const incident = stateManager.getIncident('inc-test-123');
    expect(incident.smsSent.customer.down).toHaveLength(1);
    expect(incident.smsSent.customer.down[0]).toBe('hash123');
  });

  it('wasCustomerSmsSent returns true if sent', () => {
    stateManager.createIncident({ id: 'inc-test-123' });
    stateManager.markCustomerSmsSent('inc-test-123', 'down', 'hash123');
    expect(stateManager.wasCustomerSmsSent('inc-test-123', 'down', 'hash123')).toBe(true);
    expect(stateManager.wasCustomerSmsSent('inc-test-123', 'fixed', 'hash123')).toBe(false);
  });

  it('addAiCost tracks AI costs', () => {
    stateManager.addAiCost(0.002);
    stateManager.addAiCost(0.003);
    expect(stateManager.getAiCostToday()).toBe(0.005);
  });

  it('checkAiCostCap returns true when under cap', () => {
    stateManager.addAiCost(1.0);
    expect(stateManager.checkAiCostCap(10.0)).toBe(true);
  });

  it('checkAiCostCap returns false when at or over cap', () => {
    stateManager.addAiCost(10.0);
    expect(stateManager.checkAiCostCap(10.0)).toBe(false);
  });

  it('persists state to file', () => {
    stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
    stateManager.incrementDailyCounter('smsCount', 3);

    // Create new instance to verify persistence
    const newStateManager = new StateManager({ stateFile: TEST_STATE_FILE });
    expect(newStateManager.state.incidents['inc-test-123']).toBeDefined();
    expect(newStateManager.getDailyCounter('smsCount')).toBe(3);
  });
});

describe('flush failure tracking (loud, rate-limited alerts)', () => {
  let flushStateFile;

  beforeEach(() => {
    flushStateFile = path.join(os.tmpdir(), `agent-flush-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  });

  afterEach(() => {
    if (fs.existsSync(flushStateFile)) fs.unlinkSync(flushStateFile);
    const sidecar = `${flushStateFile}.flush-failures`;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  });

  it('tracks consecutive failures and stays silent below the threshold', () => {
    const sm = new StateManager({ stateFile: flushStateFile });
    sm.recordFlushFailure(new Error('boom'));
    expect(sm.getFlushFailureInfo().consecutiveFailures).toBe(1);
    expect(sm.shouldFlushAlert()).toBe(false);
  });

  it('reports shouldFlushAlert at the threshold', () => {
    const sm = new StateManager({ stateFile: flushStateFile });
    for (let i = 0; i < 3; i++) sm.recordFlushFailure(new Error('boom'));
    expect(sm.getFlushFailureInfo().consecutiveFailures).toBe(3);
    expect(sm.shouldFlushAlert()).toBe(true);
  });

  it('does not re-alert until cooldown after marking alert sent', () => {
    const sm = new StateManager({ stateFile: flushStateFile });
    for (let i = 0; i < 3; i++) sm.recordFlushFailure(new Error('boom'));
    expect(sm.shouldFlushAlert()).toBe(true);
    sm.markFlushAlertSent();
    expect(sm.shouldFlushAlert()).toBe(false);
  });

  it('a successful flush resets the consecutive failure count', () => {
    const sm = new StateManager({ stateFile: flushStateFile });
    for (let i = 0; i < 3; i++) sm.recordFlushFailure(new Error('boom'));
    sm.recordFlushSuccess();
    expect(sm.getFlushFailureInfo().consecutiveFailures).toBe(0);
    expect(sm.shouldFlushAlert()).toBe(false);
  });
});