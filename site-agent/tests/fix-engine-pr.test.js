import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FixEngine } from '../lib/fix-engine.js';
import { StateManager } from '../lib/state.js';
import { Analyzer } from '../lib/analyzer.js';
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

// All git commands are mocked: no repo is touched.
vi.mock('child_process', () => ({
  execSync: vi.fn().mockReturnValue(Buffer.from('')),
}));

describe('FixEngine - PR-only AI code fixes', () => {
  let fixEngine;
  let stateManager;
  let stateFile;
  let tmpDir;
  let prCalls;

  const config = {
    autoFixEnabled: true,
    autoFixProtectedAreas: false,
    ai: { patchMode: 'pr_only' },
    git: {
      repoUrl: 'https://github.com/test/repo.git',
      mainBranch: 'main',
      deployToken: 'test-deploy-token',
    },
    vercel: {
      token: 'test-vercel-token',
      projectId: 'test-project-id',
      orgId: 'test-org-id',
      rollbackWindowMinutes: 60,
    },
    paths: { stateFile: null },
  };

  const analysis = {
    selected: {
      cause: 'Code bug in cart',
      solution: { action: 'patch', description: 'Fix cart bug', risk: 'low' },
    },
    riskLevel: 'low',
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-fix-pr-'));
    stateFile = path.join(tmpDir, `state-${process.pid}-${Date.now()}.json`);
    config.paths.stateFile = stateFile;
    stateManager = new StateManager({ stateFile });
    const analyzer = new Analyzer({ config, stateManager });
    fixEngine = new FixEngine({ config, stateManager, analyzer });

    // Fix docs land in the unique temp dir, not the repo.
    vi.spyOn(process, 'cwd').mockReturnValue(tmpDir);

    prCalls = [];
    global.fetch = vi.fn().mockImplementation((url, options) => {
      prCalls.push({ url, options });
      return Promise.resolve({
        ok: true,
        json: async () => ({ html_url: 'https://github.com/test/repo/pull/42' }),
      });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete global.fetch;
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('opens a PR for fix/incident-<id> and never deploys', async () => {
    const incident = stateManager.createIncident({
      id: 'inc-pr-1',
      trigger: 'cart',
      protectedArea: false,
    });

    const result = await fixEngine.applyCodeFix(incident, analysis);

    expect(result.success).toBe(true);
    expect(result.action).toBe('pr-created');
    expect(result.branch).toBe('fix/incident-inc-pr-1');
    expect(result.prUrl).toBe('https://github.com/test/repo/pull/42');
    expect(result.requiresApproval).toBe(true);

    // GitHub PR API called with the right repo, branch and base.
    expect(prCalls.length).toBe(1);
    expect(prCalls[0].url).toBe('https://api.github.com/repos/test/repo/pulls');
    expect(prCalls[0].options.method).toBe('POST');
    expect(prCalls[0].options.headers.Authorization).toBe('Bearer test-deploy-token');
    const body = JSON.parse(prCalls[0].options.body);
    expect(body.head).toBe('fix/incident-inc-pr-1');
    expect(body.base).toBe('main');

    // Branch created, committed and pushed. The push authenticates via
    // DEPLOY_TOKEN embedded in the remote URL (never logged) and is
    // restricted to fix/incident-* branches.
    const gitCommands = execSync.mock.calls.map(c => String(c[0]));
    expect(gitCommands.some(c => c.includes('git checkout -b fix/incident-inc-pr-1'))).toBe(true);
    const pushCmd = gitCommands.find(c => c.startsWith('git push '));
    expect(pushCmd).toBeDefined();
    expect(pushCmd).toContain('test-deploy-token@github.com');
    expect(pushCmd).toContain('fix/incident-inc-pr-1');

    // Structural guarantees: no deploy method exists any more,
    // and nothing contacted Vercel's deploy/promote endpoints.
    expect(fixEngine.deploy).toBeUndefined();
    expect(prCalls[0].url).not.toContain('api.vercel.com');
  });

  it('forces pr_only even when AI_PATCH_MODE is misconfigured', async () => {
    const configBad = { ...config, ai: { patchMode: 'auto-deploy' } };
    const engineBad = new FixEngine({
      config: configBad,
      stateManager,
      analyzer: new Analyzer({ config: configBad, stateManager }),
    });
    vi.spyOn(process, 'cwd').mockReturnValue(tmpDir);

    const incident = stateManager.createIncident({ id: 'inc-pr-2', trigger: 'cart' });
    const result = await engineBad.applyCodeFix(incident, analysis);

    expect(result.action).toBe('pr-created');
    expect(result.requiresApproval).toBe(true);
  });

  it('throws and cleans up the branch when the PR API fails', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      text: async () => 'bad head',
    });

    const incident = stateManager.createIncident({ id: 'inc-pr-3', trigger: 'cart' });
    await expect(fixEngine.applyCodeFix(incident, analysis))
      .rejects.toThrow('GitHub PR API failed: 422');

    const gitCommands = execSync.mock.calls.map(c => String(c[0]));
    expect(gitCommands.some(c => c.includes('git branch -D fix/incident-inc-pr-3'))).toBe(true);
  });

  it('parseRepoUrl handles https and git@ forms', () => {
    expect(fixEngine.parseRepoUrl()).toEqual({ owner: 'test', repo: 'repo' });
    const configSsh = { ...config, git: { ...config.git, repoUrl: 'git@github.com:test/repo.git' } };
    const engineSsh = new FixEngine({
      config: configSsh,
      stateManager,
      analyzer: new Analyzer({ config, stateManager }),
    });
    expect(engineSsh.parseRepoUrl()).toEqual({ owner: 'test', repo: 'repo' });
  });
});
