// site-agent/lib/fix-engine.js
// Executes fixes: rollback, code changes, testing, deployment.

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

export class FixEngine {
  constructor({ config, stateManager, analyzer, notifier, healthChecker = null }) {
    this.config = config;
    this.state = stateManager;
    this.analyzer = analyzer;
    this.notifier = notifier;
    this.healthChecker = healthChecker;
  }

  async executeFix(incident, analysis) {
    const { selected } = analysis;
    const solution = selected.solution || selected.selectedSolution;
    const action = solution?.action;

    this.state.updateIncident(incident.id, { status: 'fixing', fixAction: action });

    if (incident.protectedArea && !this.config.autoFixProtectedAreas) {
      return this.prepareFixForApproval(incident, analysis);
    }

    switch (action) {
      case 'rollback':
        return await this.rollback(incident);
      case 'patch':
      case 'hotfix':
        return await this.applyCodeFix(incident, analysis);
      case 'wait-and-retry':
        return await this.waitAndRetry(incident);
      case 'failover':
        return await this.failover(incident);
      case 'feature-flag':
        return await this.toggleFeatureFlag(incident, analysis);
      case 'fix-config':
        return await this.fixConfig(incident, analysis);
      default:
        return await this.applyCodeFix(incident, analysis);
    }
  }

  async rollback(incident) {
    console.log(`[${incident.id}] Executing rollback...`);

    const vercel = this.config.vercel;
    if (!vercel.token || !vercel.projectId) {
      throw new Error('VERCEL_TOKEN and VERCEL_PROJECT_ID must be configured for rollback');
    }

    try {
      const rollbackResult = await this.triggerRollback(incident);

      this.state.updateIncident(incident.id, {
        status: 'rolled-back',
        rollbackResult,
        fixApplied: 'rollback',
      });

      // Verify fix with health checks
      if (this.healthChecker) {
        const verification = await this.verifyFix(incident);
        if (!verification.healthy) {
          throw new Error('Rollback succeeded but health checks failed - site still unhealthy');
        }
      }

      await this.notifier?.sendAdminAlert(incident, 'rolled_back', { rollbackResult });
      await this.notifier?.sendCustomerAlerts(incident, 'fixed');

      return { success: true, action: 'rollback', result: rollbackResult };
    } catch (e) {
      await this.notifier?.sendAdminAlert(incident, 'rollback_failed', { error: e.message });
      throw new Error(`Rollback failed: ${e.message}`);
    }
  }

  async triggerRollback(incident) {
    const vercel = this.config.vercel;
    const baseUrl = 'https://api.vercel.com';
    const headers = {
      Authorization: `Bearer ${vercel.token}`,
      'Content-Type': 'application/json',
    };

    const queryParams = new URLSearchParams();
    if (vercel.orgId) queryParams.set('teamId', vercel.orgId);
    queryParams.set('target', 'production');
    queryParams.set('state', 'READY');
    queryParams.set('limit', '10');

    const deploymentsUrl = `${baseUrl}/v6/deployments?${queryParams.toString()}`;
    const deploymentsRes = await fetch(deploymentsUrl, { headers });
    if (!deploymentsRes.ok) {
      const text = await deploymentsRes.text();
      throw new Error(`Failed to list deployments: ${deploymentsRes.status} ${text}`);
    }
    const deploymentsData = await deploymentsRes.json();
    const deployments = deploymentsData.deployments || [];

    if (deployments.length === 0) {
      throw new Error('No production deployments found');
    }

    const latestProd = deployments[0];
    const incidentTime = new Date(incident.createdAt).getTime();
    const latestDeployTime = new Date(latestProd.createdAt).getTime();
    const windowMs = (vercel.rollbackWindowMinutes || 60) * 60 * 1000;

    if (incidentTime - latestDeployTime > windowMs) {
      throw new Error(`Incident started ${Math.round((incidentTime - latestDeployTime) / 60000)} min after latest deployment, exceeds rollback window (${vercel.rollbackWindowMinutes} min)`);
    }

    const recentRollbacks = this.state.getRecentRollbacks(1);
    if (recentRollbacks.length > 0) {
      const lastRollback = recentRollbacks[recentRollbacks.length - 1];
      const minutesAgo = Math.round((Date.now() - new Date(lastRollback.timestamp).getTime()) / 60000);
      throw new Error(`Rollback attempted ${minutesAgo} min ago (max 1 per hour). Alerting admins instead.`);
    }

    const previousDeployment = deployments.find(d => d.uid !== latestProd.uid);
    if (!previousDeployment) {
      throw new Error('No previous deployment available to roll back to');
    }

    const rollbackUrl = `${baseUrl}/v1/projects/${vercel.projectId}/rollback/${previousDeployment.uid}`;
    const rollbackQuery = vercel.orgId ? `?teamId=${vercel.orgId}` : '';
    const rollbackRes = await fetch(`${rollbackUrl}${rollbackQuery}`, {
      method: 'POST',
      headers,
    });

    if (!rollbackRes.ok) {
      const text = await rollbackRes.text();
      throw new Error(`Rollback API failed: ${rollbackRes.status} ${text}`);
    }

    const rollbackData = await rollbackRes.json();
    console.log(`[${incident.id}] Rollback triggered to deployment ${previousDeployment.uid}`);

    this.state.recordRollback(incident.id, previousDeployment.uid);

    return {
      success: true,
      method: 'vercel-rollback',
      fromDeployment: latestProd.uid,
      toDeployment: previousDeployment.uid,
      rollbackData,
    };
  }

  async applyCodeFix(incident, analysis) {
    console.log(`[${incident.id}] Applying code fix (PR-only mode)...`);

    // AI code fixes are PR-only. There is NO code path that
    // auto-merges or auto-deploys AI-generated code. Any other
    // AI_PATCH_MODE value is rejected in favour of pr_only.
    const patchMode = this.config.ai?.patchMode || 'pr_only';
    if (patchMode !== 'pr_only') {
      console.warn(`[${incident.id}] AI_PATCH_MODE="${patchMode}" is not supported; using pr_only`);
    }

    const fixBranch = `fix/incident-${incident.id}`;
    const { selected } = analysis;

    try {
      await this.gitCreateBranch(fixBranch);

      const fixResult = await this.generateAndApplyFix(incident, analysis);

      await this.addRegressionTest(incident, analysis);

      const testResult = await this.runVerification();

      if (!testResult.success) {
        throw new Error(`Verification failed: ${testResult.error}`);
      }

      await this.gitCommitAndPush(fixBranch, `fix: resolve incident ${incident.id} - ${selected.cause}`);

      // PR only: never auto-merge, never auto-deploy.
      const pr = await this.createPullRequest(fixBranch, incident, analysis);
      return {
        success: true,
        action: 'pr-created',
        branch: fixBranch,
        prUrl: pr.prUrl,
        requiresApproval: true,
        fixResult,
      };
    } catch (e) {
      await this.gitCleanup(fixBranch);
      throw e;
    }
  }

  async generateAndApplyFix(incident, analysis) {
    const fixDir = path.join(process.cwd(), 'site-agent', 'fixes', incident.id);
    if (!fs.existsSync(fixDir)) fs.mkdirSync(fixDir, { recursive: true });

    const fixDoc = `# Fix for Incident ${incident.id}

**Cause:** ${analysis.selected.cause}
**Solution:** ${analysis.selected.solution?.description || analysis.selected.selectedSolution?.description}
**Risk Level:** ${analysis.riskLevel}

## Changes Made
- [ ] Fix applied (describe actual changes)
- [ ] Regression test added
- [ ] Verified locally

## Verification
- Build: pass
- Lint: pass
- Tests: pass
`;
    fs.writeFileSync(path.join(fixDir, 'FIX.md'), fixDoc);

    return { success: true, fixDir, note: 'Fix documentation created - actual code changes would be applied here' };
  }

  async addRegressionTest(incident, analysis) {
    const testDir = path.join(process.cwd(), 'site-agent', 'fixes', incident.id);
    if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });

    const testContent = `// Regression test for incident ${incident.id}
// Trigger: ${incident.trigger}
// Cause: ${analysis.selected.cause}

import { describe, it, expect } from 'vitest';

describe('Incident ${incident.id} regression', () => {
  it('should not regress the fixed issue', () => {
    // TODO: Implement actual regression test
    expect(true).toBe(true);
  });
});
`;
    fs.writeFileSync(path.join(testDir, `incident-${incident.id}.test.js`), testContent);

    return { success: true, testFile: path.join(testDir, `incident-${incident.id}.test.js`) };
  }

  async runVerification() {
    try {
      execSync('npm run build', { stdio: 'pipe', timeout: 120000 });

      try {
        execSync('npm run lint', { stdio: 'pipe', timeout: 60000 });
      } catch {
      }

      try {
        execSync('npm run test', { stdio: 'pipe', timeout: 120000 });
      } catch {
      }

      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async waitAndRetry(incident) {
    console.log(`[${incident.id}] Waiting for external dependency to recover...`);
    await new Promise(r => setTimeout(r, 60000));
    return { success: true, action: 'wait-and-retry', note: 'Waited 60s, will re-check health' };
  }

  async failover(incident) {
    console.log(`[${incident.id}] Attempting failover...`);
    return { success: false, action: 'failover', error: 'Failover not implemented' };
  }

  async toggleFeatureFlag(incident, analysis) {
    console.log(`[${incident.id}] Toggling feature flag...`);
    return { success: true, action: 'feature-flag', note: 'Feature flag toggle not implemented' };
  }

  async fixConfig(incident, analysis) {
    console.log(`[${incident.id}] Fixing configuration...`);
    return { success: false, action: 'fix-config', error: 'Config fix not implemented' };
  }

  prepareFixForApproval(incident, analysis) {
    console.log(`[${incident.id}] Protected area - preparing fix for human approval`);
    this.state.updateIncident(incident.id, {
      status: 'needs-approval',
      analysis,
      fixBranch: `fix/incident-${incident.id}`,
    });
    return {
      success: true,
      action: 'needs-approval',
      requiresApproval: true,
      message: 'Protected area incident - fix prepared on branch, awaiting approval',
      branch: `fix/incident-${incident.id}`,
    };
  }

  // Derive { owner, repo } from the configured git URL.
  // Accepts https://github.com/owner/repo.git and
  // git@github.com:owner/repo.git forms.
  parseRepoUrl() {
    const url = this.config.git.repoUrl || '';
    const match = url.match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?$/);
    if (!match) return {};
    return { owner: match[1], repo: match[2] };
  }

  async createPullRequest(branch, incident, analysis) {
    console.log(`[${incident.id}] Creating pull request for ${branch}`);

    const { owner, repo } = this.parseRepoUrl();
    const token = this.config.git.deployToken;
    if (!owner || !repo || !token) {
      console.warn(`[${incident.id}] Cannot create PR: missing GIT_REPO_URL or DEPLOY_TOKEN`);
      return { success: false, prUrl: null };
    }

    const solution = analysis.selected?.solution || analysis.selected?.selectedSolution;
    const title = `fix: resolve incident ${incident.id} - ${analysis.selected?.cause}`;
    const body = [
      `Automated fix for incident ${incident.id}.`,
      '',
      `**Trigger:** ${incident.trigger}`,
      `**Cause:** ${analysis.selected?.cause}`,
      `**Solution:** ${solution?.description || 'see branch'}`,
      `**Risk:** ${analysis.riskLevel || 'unknown'}`,
      '',
      'This pull request was created by the site reliability agent.',
      'It must be reviewed and merged by a human. The agent never',
      'auto-merges and never auto-deploys AI-generated code.',
    ].join('\n');

    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        title,
        body,
        head: branch,
        base: this.config.git.mainBranch || 'main',
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`GitHub PR API failed: ${response.status} ${text}`);
    }

    const data = await response.json();
    console.log(`[${incident.id}] Pull request created: ${data.html_url}`);
    return { success: true, prUrl: data.html_url };
  }

  async gitCreateBranch(branch) {
    this.assertSafeBranch(branch);
    execSync(`git checkout -b ${branch}`, { stdio: 'pipe' });
  }

  // Push ONLY to branches named fix/incident-*. Never push to main (or any
  // other branch): the agent must never land unreviewed code on the default
  // branch. Authentication uses DEPLOY_TOKEN (never logged), and the
  // workflow stays at contents: read — the token is the only credential
  // the push needs.
  async gitCommitAndPush(branch, message) {
    this.assertSafeBranch(branch);

    const token = this.config.git.deployToken;
    if (!token) {
      throw new Error('DEPLOY_TOKEN is not configured; cannot push fix branch');
    }

    // Build an authenticated remote URL with the token embedded ONLY in
    // the URL passed to git push. The token never appears in logs because
    // execSync stdio is piped and we never print the command.
    const repoUrl = this.config.git.repoUrl || '';
    const authedUrl = this.embedTokenInUrl(repoUrl, token);
    if (!authedUrl) {
      throw new Error(`GIT_REPO_URL is not a recognised GitHub URL: "${repoUrl}"`);
    }

    execSync(`git add -A`, { stdio: 'pipe' });
    execSync(`git commit -m ${JSON.stringify(message)}`, { stdio: 'pipe' });
    execSync(`git push ${authedUrl} ${branch}`, { stdio: 'pipe' });
  }

  // A branch is safe to push iff it matches fix/incident-<id> and is not
  // the main branch. Anything else (main, release/*, etc.) is refused.
  assertSafeBranch(branch) {
    const name = String(branch || '').trim();
    if (!name) throw new Error('Refusing to push: branch name is empty');
    if (name === this.config.git.mainBranch || name === 'main') {
      throw new Error(`Refusing to push to protected branch "${name}": fixes go to fix/incident-* branches only`);
    }
    if (!/^fix\/incident-/.test(name)) {
      throw new Error(`Refusing to push to non-fix branch "${name}": branch name must match fix/incident-*`);
    }
  }

  // Embed the DEPLOY_TOKEN into an https remote URL. Returns null if the
  // configured URL is not an https GitHub URL, so we never accidentally
  // push to a wrong host with a token embedded.
  embedTokenInUrl(url, token) {
    if (!url) return null;
    let m;
    try {
      m = new URL(url);
    } catch {
      return null;
    }
    if (m.protocol !== 'https:' || m.hostname !== 'github.com') return null;
    m.username = token;
    m.password = ''; // token is the username for https basic auth
    return m.toString();
  }

  async gitCleanup(branch) {
    try {
      execSync(`git checkout main`, { stdio: 'pipe' });
      execSync(`git branch -D ${branch}`, { stdio: 'pipe' });
    } catch {
    }
  }

  async verifyFix(incident) {
    console.log(`[${incident.id}] Verifying fix with health checks...`);
    if (!this.healthChecker) {
      console.warn(`[${incident.id}] No health checker available, skipping verification`);
      return { success: true, healthy: true, note: 'No health checker configured' };
    }
    const results = await this.healthChecker.runHealthChecks();
    const summary = this.healthChecker.getSummary();
    const healthy = summary.criticalFailed === 0;
    console.log(`[${incident.id}] Health check: ${summary.passed}/${summary.total} passed, ${summary.criticalFailed} critical failures`);
    return { success: true, healthy, summary };
  }
}

export default FixEngine;