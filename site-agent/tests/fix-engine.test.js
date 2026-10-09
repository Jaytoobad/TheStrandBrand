import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FixEngine } from '../lib/fix-engine.js';
import { StateManager } from '../lib/state.js';
import { Analyzer } from '../lib/analyzer.js';

describe('FixEngine', () => {
  let fixEngine;
  let stateManager;
  let analyzer;
  let mockFetch;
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
      projectId: 'prj_test123',
      orgId: 'team_test123',
    },
    ai: {
      apiKey: '',
      model: 'gpt-4o-mini',
      dailyCostCapUsd: 10,
      maxTokensPerRequest: 4000,
    },
    paths: {
      stateFile: './site-agent/test-state.json',
    },
  };

  beforeEach(() => {
    stateManager = new StateManager({ stateFile: config.paths.stateFile });
    stateManager.state.incidents = {};
    stateManager.save();

    analyzer = new Analyzer({ config, stateManager });
    fixEngine = new FixEngine({ config, stateManager, analyzer });
    mockFetch = vi.fn();
    global.fetch = mockFetch;
    vi.resetAllMocks();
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

    it('executes rollback when action is rollback and verifies health', async () => {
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

      // Mock successful Vercel API responses
      mockFetch
        .mockResolvedValueOnce({ // List deployments
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_current', createdAt: '2026-10-09T12:00:00Z' },
              { uid: 'dpl_previous', createdAt: '2026-10-09T10:00:00Z' },
            ],
          }),
        })
        .mockResolvedValueOnce({ // Promote deployment
          ok: true,
          json: async () => ({ success: true, url: 'https://example.com' }),
        });

      const result = await fixEngine.executeFix(incident, analysis);

      expect(result.success).toBe(true);
      expect(result.action).toBe('rollback');
      expect(result.result).toBeDefined();
      expect(result.result.deploymentId).toBe('dpl_previous');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('throws if Vercel config missing for rollback', async () => {
      const configNoVercel = { ...config, vercel: { token: '', projectId: '', orgId: '' } };
      const engineNoVercel = new FixEngine({ config: configNoVercel, stateManager, analyzer });

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const analysis = {
        selected: { cause: 'Regression', solution: { action: 'rollback', description: 'Rollback', risk: 'low' } },
      };

      await expect(engineNoVercel.executeFix(incident, analysis))
        .rejects.toThrow('VERCEL_TOKEN, VERCEL_PROJECT_ID, and VERCEL_ORG_ID must be configured');
    });

    it('throws if rollback API fails', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const analysis = {
        selected: { cause: 'Regression', solution: { action: 'rollback', description: 'Rollback', risk: 'low' } },
      };

      // Mock failed deployment list
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized',
      });

      await expect(fixEngine.executeFix(incident, analysis))
        .rejects.toThrow('Failed to list deployments');
    });

    it('throws if no deployments available for rollback', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const analysis = {
        selected: { cause: 'Regression', solution: { action: 'rollback', description: 'Rollback', risk: 'low' } },
      };

      // Mock empty deployments
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ deployments: [] }),
      });

      await expect(fixEngine.executeFix(incident, analysis))
        .rejects.toThrow('No READY production deployments found');
    });

    it('throws if promote API fails', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const analysis = {
        selected: { cause: 'Regression', solution: { action: 'rollback', description: 'Rollback', risk: 'low' } },
      };

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_current', createdAt: '2026-10-09T12:00:00Z' },
              { uid: 'dpl_previous', createdAt: '2026-10-09T10:00:00Z' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          text: async () => 'Internal Server Error',
        });

      await expect(fixEngine.executeFix(incident, analysis))
        .rejects.toThrow('Failed to promote deployment');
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

  describe('rollback', () => {
    it('updates incident status to rolled-back on success', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            deployments: [
              { uid: 'dpl_current', createdAt: '2026-10-09T12:00:00Z' },
              { uid: 'dpl_previous', createdAt: '2026-10-09T10:00:00Z' },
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
              { uid: 'dpl_current', createdAt: '2026-10-09T12:00:00Z' },
              { uid: 'dpl_previous', createdAt: '2026-10-09T10:00:00Z' },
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
      const execSync = vi.fn().mockImplementation(() => { throw new Error('git error'); });
      vi.doMock('child_process', () => ({ execSync }));
      await expect(fixEngine.gitCleanup('test-branch')).resolves.toBeUndefined();
    });
  });
});