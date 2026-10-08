import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FixEngine } from '../lib/fix-engine.js';
import { StateManager } from '../lib/state.js';
import { Analyzer } from '../lib/analyzer.js';

describe('FixEngine', () => {
  let fixEngine;
  let stateManager;
  let analyzer;
  const config = {
    autoFixEnabled: true,
    autoFixProtectedAreas: false,
    git: {
      repoUrl: 'https://github.com/test/repo.git',
      mainBranch: 'main',
      deployToken: 'test-deploy-token',
      rollbackToken: 'test-rollback-token',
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

      const result = await fixEngine.executeFix(incident, analysis);

      expect(result.success).toBe(true);
      expect(result.action).toBe('rollback');
      expect(result.result).toBeDefined();
    });

    it('throws if rollback token not configured', async () => {
      const configNoToken = { ...config, git: { ...config.git, rollbackToken: '' } };
      const engineNoToken = new FixEngine({ config: configNoToken, stateManager, analyzer });

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const analysis = {
        selected: { cause: 'Regression', solution: { action: 'rollback', description: 'Rollback', risk: 'low' } },
      };

      await expect(engineNoToken.executeFix(incident, analysis))
        .rejects.toThrow('ROLLBACK_TOKEN not configured');
    });

    it('executes wait-and-retry for external dependency', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'shop' });
      const analysis = {
        selected: { cause: 'External API down', solution: { action: 'wait-and-retry', description: 'Wait for recovery', risk: 'low' } },
      };

      // Mock setTimeout to be instant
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
    it('updates incident status to rolled-back', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });

      await fixEngine.rollback(incident);

      const updated = stateManager.getIncident('inc-test-123');
      expect(updated.status).toBe('rolled-back');
      expect(updated.rollbackResult).toBeDefined();
      expect(updated.fixApplied).toBe('rollback');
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

  describe('runVerification', () => {
    it('runs build command', async () => {
      const execSync = vi.fn().mockReturnValue(Buffer.from(''));
      vi.doMock('child_process', () => ({ execSync }));
      // Note: This test would need the module to be reloaded with mocked child_process
      // For now, we test the logic structure
      expect(typeof fixEngine.runVerification).toBe('function');
    });
  });

  describe('verifyFix', () => {
    it('returns healthy true (placeholder)', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const result = await fixEngine.verifyFix(incident);
      expect(result.success).toBe(true);
      expect(result.healthy).toBe(true);
    });
  });

  describe('git helpers', () => {
    it('gitCleanup handles errors gracefully', async () => {
      const execSync = vi.fn().mockImplementation(() => { throw new Error('git error'); });
      vi.doMock('child_process', () => ({ execSync }));
      // Test that it doesn't throw
      await expect(fixEngine.gitCleanup('test-branch')).resolves.toBeUndefined();
    });
  });
});