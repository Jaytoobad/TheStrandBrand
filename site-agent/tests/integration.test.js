import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SiteReliabilityAgent } from '../index.js';
import { StateManager } from '../lib/state.js';
import { DryRunSmsAdapter } from '../lib/sms-adapter.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('SiteReliabilityAgent - Integration', () => {
  let agent;
  let stateManager;
  let stateFile;
  let incidentsDir;
  const config = {
    enabled: true,
    autoFixEnabled: false, // Default to diagnose-only for safety
    autoFixProtectedAreas: false,
    incident: { confirmationThreshold: 3, maxFixAttempts: 3 },
    healthChecks: {
      urls: [
        { path: '/', name: 'home', critical: true },
        { path: '/checkout', name: 'checkout', critical: true },
      ],
      timeoutMs: 5000,
      retries: 0,
      retryDelayMs: 100,
    },
    sms: {
      provider: 'dry-run',
      adminPhone: '+233541988028',
      alternateAdminPhone: '+233541988029',
      dailySmsCap: 100,
      maxRecipientsPerIncident: 50,
      customerSmsDelayMinutes: 5,
      customerOrderWindowDays: 30,
    },
    supabase: { url: '', serviceRoleKey: '' },
    siteUrl: 'https://example.com',
    paths: { stateFile, incidentsDir },
    ai: { apiKey: '', model: 'gpt-4o-mini', dailyCostCapUsd: 10 },
    git: { repoUrl: '', mainBranch: 'main', deployToken: '', rollbackToken: '' },
    limits: { maxIncidentsPerDay: 50, maxFixAttemptsPerIncident: 3, maxAnalysisRetries: 2 },
  };

  beforeEach(() => {
    const tmp = path.join(os.tmpdir(), `test-integration-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    stateFile = path.join(tmp, 'test-state.json');
    incidentsDir = path.join(tmp, 'incidents');
    config.paths.stateFile = stateFile;
    config.paths.incidentsDir = incidentsDir;

    if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });

    stateManager = new StateManager({ stateFile: config.paths.stateFile });
    stateManager.state.incidents = {};
    stateManager.state.dailyCounters = {};
    stateManager.save();

    agent = new SiteReliabilityAgent({ config });
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete global.fetch;
    const tmp = path.dirname(stateFile);
    if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('returns skipped when disabled', async () => {
    const disabledAgent = new SiteReliabilityAgent({ config: { ...config, enabled: false } });
    const result = await disabledAgent.runOnce();
    expect(result.skipped).toBe(true);
    expect(result.reason).toBe('disabled');
  });

  it('runs health checks and returns summary', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    const result = await agent.runOnce();

    expect(result.success).toBe(true);
    expect(result.summary).toBeDefined();
    expect(result.summary.total).toBeGreaterThanOrEqual(2);
    expect(result.summary.healthy).toBe(true);
  });

  it('creates incident after threshold consecutive failures', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    // Run 3 times to reach threshold
    for (let i = 0; i < 3; i++) {
      await agent.runOnce();
    }

    // Reload state to get latest from file
    const freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incidents = freshStateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(2); // home and checkout both fail
    expect(incidents.map(i => i.trigger).sort()).toEqual(['checkout', 'home']);
    expect(incidents.every(i => i.consecutiveFailures >= 3)).toBe(true);
  });

  it('sends admin alerts on incident detection', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    for (let i = 0; i < 3; i++) {
      await agent.runOnce();
    }

    const freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incidents = freshStateManager.getRecentIncidents(10);
    // Both incidents should have admin SMS sent
    for (const incident of incidents) {
      expect(incident.smsSent.admin.length).toBeGreaterThan(0);
    }
  });

  it('does not create duplicate incident for same trigger', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    for (let i = 0; i < 5; i++) {
      await agent.runOnce();
    }

    const freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incidents = freshStateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(2); // home and checkout
    expect(incidents.map(i => i.trigger).sort()).toEqual(['checkout', 'home']);
    // Each trigger should only have one incident (no duplicates)
    const triggers = incidents.map(i => i.trigger);
    const uniqueTriggers = [...new Set(triggers)];
    expect(uniqueTriggers.length).toBe(2);
  });

  it('handles mixed health check results', async () => {
    global.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })  // home
      .mockResolvedValueOnce({ ok: false, status: 500 }); // checkout

    await agent.runOnce();
    await agent.runOnce();
    await agent.runOnce();

    const freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incidents = freshStateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(1);
    expect(incidents[0].trigger).toBe('checkout');
  });

  it('kill switch stops all operations', async () => {
    const killSwitchAgent = new SiteReliabilityAgent({ config: { ...config, enabled: false } });
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    const result = await killSwitchAgent.runOnce();
    expect(result.skipped).toBe(true);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('respects AI daily cost cap', async () => {
    const configWithAI = { ...config, ai: { ...config.ai, apiKey: 'test-key' } };
    const agentWithAI = new SiteReliabilityAgent({ config: configWithAI });

    // Set AI cost to cap
    stateManager.addAiCost(10.0);

    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    await agentWithAI.runOnce();
    await agentWithAI.runOnce();
    await agentWithAI.runOnce();

    const freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incidents = freshStateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(2); // home and checkout
    // Should still work but use rule-based analysis
    for (const incident of incidents) {
      expect(incident.analysis?.method).toBe('rule-based');
    }
  });

  it('respects the AI daily call cap', async () => {
    const configWithAI = {
      ...config,
      ai: { ...config.ai, apiKey: 'test-key', dailyCallCap: 0 },
    };
    const agentWithAI = new SiteReliabilityAgent({ config: configWithAI });

    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    await agentWithAI.runOnce();
    await agentWithAI.runOnce();
    await agentWithAI.runOnce();

    const freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incidents = freshStateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(2);
    // Zero-cap means AI is never consulted, so every analysis is rule-based.
    for (const incident of incidents) {
      expect(incident.analysis?.method).toBe('rule-based');
    }
    // And the AI endpoint must never have been hit.
    expect(global.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining('chat/completions'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('falls back to rule-based when the AI endpoint returns non-JSON', async () => {
    const configWithAI = { ...config, ai: { ...config.ai, apiKey: 'test-key' } };
    const agentWithAI = new SiteReliabilityAgent({ config: configWithAI });

    global.fetch = vi.fn().mockImplementation((url) => {
      if (url.includes('chat/completions')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ choices: [{ message: { content: 'not json at all' } }] }),
        });
      }
      return Promise.resolve({ ok: false, status: 500 });
    });
    await agentWithAI.runOnce();
    await agentWithAI.runOnce();
    await agentWithAI.runOnce();

    const freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incidents = freshStateManager.getRecentIncidents(10);
    expect(incidents.length).toBe(2);
    for (const incident of incidents) {
      expect(incident.analysis?.method).toBe('rule-based');
    }
  });

  it('marks incident needs-approval for PR-only fixes without verifying', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    for (let i = 0; i < 3; i++) {
      await agent.runOnce();
    }

    let freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const incident = freshStateManager.getRecentIncidents(10)[0];

    const stubFixEngine = {
      executeFix: vi.fn().mockResolvedValue({
        success: true,
        action: 'pr-created',
        branch: 'fix/incident-stub',
        prUrl: 'https://github.com/test/repo/pull/1',
      }),
      verifyFix: vi.fn(),
    };
    agent.fixEngine = stubFixEngine;

    const result = await agent.executeFixWithRetry(incident, {
      selected: { cause: 'Code bug', solution: { action: 'patch' } },
    });

    expect(result.success).toBe(true);
    expect(result.fixResult.action).toBe('pr-created');
    // Nothing was deployed, so there is nothing to verify.
    expect(stubFixEngine.verifyFix).not.toHaveBeenCalled();

    freshStateManager = new StateManager({ stateFile: config.paths.stateFile });
    const updated = freshStateManager.getIncident(incident.id);
    expect(updated.status).toBe('needs-approval');
    expect(updated.fixResult.branch).toBe('fix/incident-stub');
  });
});