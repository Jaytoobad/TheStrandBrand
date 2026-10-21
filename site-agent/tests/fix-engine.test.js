import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FixEngine } from '../lib/fix-engine.js';
import { StateManager } from '../lib/state.js';
import { Analyzer } from '../lib/analyzer.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const mockFetch = vi.fn();
global.fetch = mockFetch;

// All git commands are mocked: no repo is touched.
vi.mock('child_process', () => ({
  execSync: vi.fn().mockReturnValue(Buffer.from('')),
}));

describe('FixEngine', () => {
  let fixEngine;
  let stateManager;
  let analyzer;
  let stateFile;
  const config = {
    autoFixEnabled: true,
    autoFixProtectedAreas: false,
    git: {
      repoUrl: 'https://github.com/test/repo.git',
      mainBranch: 'main',
      deployToken: 'test-deploy-token',
      rollbackToken: 'test-rollback-token',
    },
    vercel: {
      token: 'test-vercel-token',
      projectId: 'test-project-id',
      orgId: 'test-org-id',
      rollbackWindowMinutes: 60,
    },
    ai: {
      apiKey: '',
      model: 'gpt-4o-mini',
      dailyCostCapUsd: 10,
      maxTokensPerRequest: 4000,
    },
    paths: {
      stateFile,
    },
  };

  beforeEach(() => {
    stateFile = path.join(os.tmpdir(), `test-state-fixengine-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    config.paths.stateFile = stateFile;
    stateManager = new StateManager({ stateFile: config.paths.stateFile });
    stateManager.state.incidents = {};
    stateManager.state.dailyCounters = {};
    stateManager.state.rollbacks = [];
    stateManager.save();

    analyzer = new Analyzer({ config, stateManager });
    fixEngine = new FixEngine({ config, stateManager, analyzer });
    vi.resetAllMocks();
    mockFetch.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
  });

  describe('executeFix', () => {
    it('returns needs-approval for protected area when autoFixProtectedAreas is false', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'checkout',
        protectedArea: true,
      });
      const analysis = {
        selected: {
          cause: 'Payment gateway error',
          solution: { action: 'patch', description: 'Fix payment handler', risk: 'low' },
        },
      };

      const result = await fixEngine.executeFix(incident, analysis);

      expect(result.success).toBe(true);
      expect(result.action).toBe('needs-approval');
      expect(result.requiresApproval).toBe(true);
      expect(result.branch).toBe('fix/incident-inc-test-123');
    });

    it('executes rollback when action is rollback', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        protectedArea: false,
      });
      const analysis = {
        selected: {
          cause: 'Recent deploy regression',
          solution: { action: 'rollback', description: 'Rollback to previous version', risk: 'low' },
        },
      };

mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        });

      const result = await fixEngine.executeFix(incident, analysis);

      expect(result.success).toBe(true);
      expect(result.action).toBe('rollback');
      expect(result.result).toBeDefined();
    });

    it('throws if Vercel config missing for rollback', async () => {
      const configNoVercel = { ...config, vercel: { ...config.vercel, token: '', projectId: '' } };
      const engineNoVercel = new FixEngine({ config: configNoVercel, stateManager, analyzer });

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const analysis = {
        selected: { cause: 'Regression', solution: { action: 'rollback', description: 'Rollback', risk: 'low' } },
      };

      await expect(engineNoVercel.executeFix(incident, analysis))
        .rejects.toThrow('VERCEL_TOKEN and VERCEL_PROJECT_ID must be configured');
    });

    it('executes wait-and-retry for external dependency', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'shop' });
      const analysis = {
        selected: { cause: 'External API down', solution: { action: 'wait-and-retry', description: 'Wait for recovery', risk: 'low' } },
      };

      vi.useFakeTimers();
      const promise = fixEngine.executeFix(incident, analysis);
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result.success).toBe(true);
      expect(result.action).toBe('wait-and-retry');
      vi.useRealTimers();
    });

    it('returns failure for failover (not implemented)', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'shop' });
      const analysis = {
        selected: { cause: 'Primary DB down', solution: { action: 'failover', description: 'Switch to replica', risk: 'high' } },
      };

      const result = await fixEngine.executeFix(incident, analysis);
      expect(result.success).toBe(false);
      expect(result.action).toBe('failover');
    });

    it('returns failure for fix-config (not implemented)', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const analysis = {
        selected: { cause: 'Config error', solution: { action: 'fix-config', description: 'Fix config', risk: 'low' } },
      };

      const result = await fixEngine.executeFix(incident, analysis);
      expect(result.success).toBe(false);
      expect(result.action).toBe('fix-config');
    });
  });

  describe('triggerRollback', () => {
    it('calls correct Vercel rollback endpoint with Authorization header', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        protectedArea: false,
        createdAt: new Date().toISOString(),
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        });

      const result = await fixEngine.triggerRollback(incident);

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch).toHaveBeenNthCalledWith(1,
        'https://api.vercel.com/v6/deployments?teamId=test-org-id&target=production&state=READY&limit=10',
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer test-vercel-token',
            'Content-Type': 'application/json',
          }),
        })
      );
      expect(mockFetch).toHaveBeenNthCalledWith(2,
        'https://api.vercel.com/v1/projects/test-project-id/rollback/dpl_previous?teamId=test-org-id',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-vercel-token',
            'Content-Type': 'application/json',
          }),
        })
      );
      expect(result.success).toBe(true);
      expect(result.toDeployment).toBe('dpl_previous');
    });

    it('uses rollback endpoint (not promote) for reverting to previous production deployment', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date().toISOString(),
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        });

      await fixEngine.triggerRollback(incident);

      const rollbackCall = mockFetch.mock.calls[1];
      expect(rollbackCall[0]).toContain('/v1/projects/test-project-id/rollback/dpl_previous');
      expect(rollbackCall[1].method).toBe('POST');
    });

    it('throws if incident outside rollback window', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date(Date.now() - 3540000).toISOString(),
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date(Date.now() - 7200000).toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 7300000).toISOString(), readyState: 'READY' },
            ],
          }),
        });

      await expect(fixEngine.triggerRollback(incident))
        .rejects.toThrow('exceeds rollback window');
    });

    it('throws if rollback attempted within 1 hour of previous rollback', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date().toISOString(),
      });

      stateManager.recordRollback('inc-old', 'dpl_old');
      const recentRollback = stateManager.getRecentRollbacks(1);
      recentRollback[0].timestamp = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      stateManager.save();

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          deployments: [
            { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
            { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
          ],
        }),
      });

      await expect(fixEngine.triggerRollback(incident))
        .rejects.toThrow('max 1 per hour');
    });

    it('throws if no previous deployment available', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date().toISOString(),
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          deployments: [
            { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
          ],
        }),
      });

      await expect(fixEngine.triggerRollback(incident))
        .rejects.toThrow('No previous deployment available');
    });

    it('throws if rollback API fails', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date().toISOString(),
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          text: async () => 'Internal Server Error',
        });

      await expect(fixEngine.triggerRollback(incident))
        .rejects.toThrow('Rollback API failed: 500');
    });

    it('throws if deployments list API fails', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date().toISOString(),
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized',
      });

      await expect(fixEngine.triggerRollback(incident))
        .rejects.toThrow('Failed to list deployments: 401');
    });

    it('includes teamId query parameter when orgId is configured', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date().toISOString(),
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        });

      await fixEngine.triggerRollback(incident);

      expect(mockFetch.mock.calls[0][0]).toContain('teamId=test-org-id');
      expect(mockFetch.mock.calls[1][0]).toContain('teamId=test-org-id');
    });

    it('works without orgId (no teamId query param)', async () => {
      const configNoOrg = { ...config, vercel: { ...config.vercel, orgId: '' } };
      const engineNoOrg = new FixEngine({ config: configNoOrg, stateManager, analyzer });

      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        createdAt: new Date().toISOString(),
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        });

      await engineNoOrg.triggerRollback(incident);

      expect(mockFetch.mock.calls[0][0]).not.toContain('teamId=');
      expect(mockFetch.mock.calls[1][0]).not.toContain('teamId=');
    });
  });

  describe('rollback', () => {
    it('updates incident status to rolled-back on success', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        });

      await fixEngine.rollback(incident);

      const updated = stateManager.getIncident('inc-test-123');
      expect(updated.status).toBe('rolled-back');
      expect(updated.rollbackResult).toBeDefined();
      expect(updated.fixApplied).toBe('rollback');
    });

    it('fails if health check fails after rollback', async () => {
      const mockHealthChecker = {
        runHealthChecks: vi.fn().mockResolvedValue([]),
        getSummary: vi.fn().mockReturnValue({ passed: 0, total: 2, criticalFailed: 1 }),
      };
      const engineWithHealth = new FixEngine({ config, stateManager, analyzer, healthChecker: mockHealthChecker });

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_latest', createdAt: new Date().toISOString(), readyState: 'READY' },
              { uid: 'dpl_previous', createdAt: new Date(Date.now() - 100000).toISOString(), readyState: 'READY' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true }),
        });

      await expect(engineWithHealth.rollback(incident))
        .rejects.toThrow('Rollback succeeded but health checks failed');
    });
  });

  describe('prepareFixForApproval', () => {
    it('sets status to needs-approval and stores analysis', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'checkout',
        protectedArea: true,
      });
      const analysis = {
        selected: { cause: 'Payment bug', solution: { action: 'patch', description: 'Fix', risk: 'low' } },
      };

      const result = await fixEngine.prepareFixForApproval(incident, analysis);

      expect(result.success).toBe(true);
      expect(result.action).toBe('needs-approval');
      const updated = stateManager.getIncident('inc-test-123');
      expect(updated.status).toBe('needs-approval');
      expect(updated.analysis).toBe(analysis);
    });
  });

  describe('verifyFix', () => {
    it('returns healthy false when health checker reports critical failures', async () => {
      const mockHealthChecker = {
        runHealthChecks: vi.fn().mockResolvedValue([]),
        getSummary: vi.fn().mockReturnValue({ passed: 0, total: 2, criticalFailed: 1 }),
      };
      const engineWithHealth = new FixEngine({ config, stateManager, analyzer, healthChecker: mockHealthChecker });

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const result = await engineWithHealth.verifyFix(incident);

      expect(result.success).toBe(true);
      expect(result.healthy).toBe(false);
      expect(result.summary.criticalFailed).toBe(1);
    });

    it('returns healthy true when all checks pass', async () => {
      const mockHealthChecker = {
        runHealthChecks: vi.fn().mockResolvedValue([]),
        getSummary: vi.fn().mockReturnValue({ passed: 5, total: 5, criticalFailed: 0 }),
      };
      const engineWithHealth = new FixEngine({ config, stateManager, analyzer, healthChecker: mockHealthChecker });

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const result = await engineWithHealth.verifyFix(incident);

      expect(result.success).toBe(true);
      expect(result.healthy).toBe(true);
    });

    it('returns healthy true with note when no health checker', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const result = await fixEngine.verifyFix(incident);

      expect(result.success).toBe(true);
      expect(result.healthy).toBe(true);
      expect(result.note).toBe('No health checker configured');
    });
  });

  describe('git helpers', () => {
    it('gitCleanup handles errors gracefully', async () => {
      const { execSync } = await import('child_process');
      execSync.mockImplementation(() => { throw new Error('git error'); });
      await expect(fixEngine.gitCleanup('test-branch')).resolves.toBeUndefined();
    });
  });
});