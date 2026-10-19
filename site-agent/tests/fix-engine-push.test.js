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

describe('FixEngine - authenticated, branch-restricted pushes', () => {
  let fixEngine;
  let stateManager;
  let stateFile;
  let tmpDir;
  let pushCalls;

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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-fix-push-'));
    stateFile = path.join(tmpDir, `state-${process.pid}-${Date.now()}.json`);
    config.paths.stateFile = stateFile;
    stateManager = new StateManager({ stateFile });
    const analyzer = new Analyzer({ config, stateManager });
    fixEngine = new FixEngine({ config, stateManager, analyzer });
    vi.spyOn(process, 'cwd').mockReturnValue(tmpDir);

    pushCalls = [];
    global.fetch = vi.fn().mockImplementation((url, options) => {
      pushCalls.push({ url, options });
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

  it('embeds DEPLOY_TOKEN in the remote URL and never logs it', async () => {
    const incident = stateManager.createIncident({ id: 'inc-push-1', trigger: 'cart' });
    await fixEngine.applyCodeFix(incident, analysis);

    const gitCommands = execSync.mock.calls.map(c => String(c[0]));
    const pushCmd = gitCommands.find(c => c.startsWith('git push '));
    expect(pushCmd).toBeDefined();

    // The token must be embedded in the URL (https basic auth: token@host).
    expect(pushCmd).toContain('test-deploy-token@github.com');
    // And the token must NOT appear anywhere else in the command line.
    const tokenOccurrences = (pushCmd.match(/test-deploy-token/g) || []).length;
    expect(tokenOccurrences).toBe(1);

    // The branch pushed is the fix/incident-* branch.
    expect(pushCmd).toContain('fix/incident-inc-push-1');
  });

  it('refuses to push to main', async () => {
    await expect(fixEngine.gitCommitAndPush('main', 'bad commit')).rejects.toThrow(
      'Refusing to push to protected branch "main"'
    );
    expect(execSync).not.toHaveBeenCalledWith(expect.stringContaining('git push'));
  });

  it('refuses to push to a non-fix branch', async () => {
    await expect(fixEngine.gitCommitAndPush('feature/delivery-estimate', 'bad commit')).rejects.toThrow(
      'Refusing to push to non-fix branch "feature/delivery-estimate"'
    );
    expect(execSync).not.toHaveBeenCalledWith(expect.stringContaining('git push'));
  });

  it('refuses to push when DEPLOY_TOKEN is missing', async () => {
    const configNoToken = { ...config, git: { ...config.git, deployToken: '' } };
    const engineNoToken = new FixEngine({ config: configNoToken, stateManager, analyzer: new Analyzer({ config: configNoToken, stateManager }) });
    await expect(engineNoToken.gitCommitAndPush('fix/incident-x', 'msg')).rejects.toThrow(
      'DEPLOY_TOKEN is not configured'
    );
  });

  it('refuses to push when GIT_REPO_URL is not a github https URL', async () => {
    const configBadUrl = { ...config, git: { ...config.git, repoUrl: 'https://gitlab.com/test/repo.git' } };
    const engineBadUrl = new FixEngine({ config: configBadUrl, stateManager, analyzer: new Analyzer({ config: configBadUrl, stateManager }) });
    await expect(engineBadUrl.gitCommitAndPush('fix/incident-x', 'msg')).rejects.toThrow(
      'GIT_REPO_URL is not a recognised GitHub URL'
    );
  });

  it('embedTokenInUrl embeds the token for https github URLs only', () => {
    expect(fixEngine.embedTokenInUrl('https://github.com/test/repo.git', 'tok')).toContain('tok@github.com');
    expect(fixEngine.embedTokenInUrl('git@github.com:test/repo.git', 'tok')).toBeNull();
    expect(fixEngine.embedTokenInUrl('https://gitlab.com/test/repo.git', 'tok')).toBeNull();
    expect(fixEngine.embedTokenInUrl('', 'tok')).toBeNull();
  });

  it('assertSafeBranch accepts fix/incident-* and rejects everything else', () => {
    expect(() => fixEngine.assertSafeBranch('fix/incident-abc')).not.toThrow();
    expect(() => fixEngine.assertSafeBranch('main')).toThrow('Refusing to push to protected branch "main"');
    expect(() => fixEngine.assertSafeBranch('feature/delivery-estimate')).toThrow('Refusing to push to non-fix branch');
    expect(() => fixEngine.assertSafeBranch('')).toThrow('Refusing to push: branch name is empty');
  });
});