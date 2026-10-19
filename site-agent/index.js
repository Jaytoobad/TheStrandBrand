// site-agent/index.js
// Main Site Reliability Agent orchestrator.
// Runs as a standalone scheduled job (cron, GitHub Actions, or serverless function).

import { CONFIG } from './config.js';
import { StateManager } from './lib/state.js';
import { HealthChecker } from './lib/health-checker.js';
import { IncidentDetector } from './lib/incident-detector.js';
import { Analyzer } from './lib/analyzer.js';
import { FixEngine } from './lib/fix-engine.js';
import { Notifier } from './lib/notifier.js';
import { createSmsAdapter } from './lib/sms-adapter.js';
import { createEmailSender } from './lib/email-sender.js';
import { createGatewayClientFromEnv } from './lib/gateway-client.js';
import { createClient } from '@supabase/supabase-js';

export class SiteReliabilityAgent {
  constructor({ config = CONFIG } = {}) {
    this.config = config;
    this.supabaseClient = this.getSupabaseClient();
    this.gatewayClient = createGatewayClientFromEnv();
    this.state = new StateManager({
      stateFile: config.paths.stateFile,
      supabaseClient: this.supabaseClient,
      gatewayClient: this.gatewayClient,
    });
    this.emailSender = createEmailSender(config);
    this.smsAdapter = createSmsAdapter({ ...config, sms: { ...config.sms, emailAlertFn: this.emailSender ? (msg) => this.emailSender.send({ to: config.sms.adminPhone, subject: msg.subject, body: msg.body }) : null } });
    this.notifier = new Notifier({ config, smsAdapter: this.smsAdapter, stateManager: this.state, emailSender: this.emailSender, supabaseClient: this.supabaseClient, gatewayClient: this.gatewayClient });
    this.healthChecker = new HealthChecker({ config, supabaseClient: this.supabaseClient });
    this.incidentDetector = new IncidentDetector({ config, stateManager: this.state });
    this.analyzer = new Analyzer({ config, stateManager: this.state });
    this.fixEngine = new FixEngine({ config, stateManager: this.state, analyzer: this.analyzer, healthChecker: this.healthChecker });
    this.running = false;
  }

  getSupabaseClient() {
    if (!this.config.supabase.url || !this.config.supabase.serviceRoleKey) {
      return null;
    }
    return createClient(this.config.supabase.url, this.config.supabase.serviceRoleKey);
  }

  // One summary line at startup showing the mode of every adapter, with no
  // secret values, so each run's log makes clear what is live vs dry-run.
  logAdapterSummary() {
    const smsMode = this.smsAdapter.constructor.name === 'SasuSyncSmsAdapter' ? 'real (SasuSync)' : 'dry-run';
    const emailMode = this.emailSender && !this.emailSender.dryRun ? 'real (Brevo)' : 'dry-run';
    const aiMode = this.analyzer.aiEnabled ? 'real (Gemini)' : 'rule-based';
    const vercel = this.config.vercel || {};
    const vercelMode = vercel.token && vercel.projectId ? 'real (Vercel rollback)' : 'dry-run';
    const git = this.config.git || {};
    const gitMode = git.deployToken ? 'real (GitHub PR)' : 'dry-run';
    const customerSmsMode = this.config.sms.customerSmsEnabled ? 'enabled' : 'disabled';
    console.log(
      `[agent] adapter modes — SMS: ${smsMode} | Email: ${emailMode} | AI: ${aiMode} | ` +
      `Vercel rollback: ${vercelMode} | Git/PR: ${gitMode} | Customer SMS: ${customerSmsMode}`
    );
  }

  async runOnce() {
    if (!this.config.enabled) {
      console.log('Agent disabled (SITE_AGENT_ENABLED=false)');
      return { success: true, skipped: true, reason: 'disabled' };
    }

    // SITE_URL is mandatory. No default: an unset URL means we do not know
    // what to health-check, so we refuse to run rather than silently hitting
    // a wrong host or sending alerts about nothing.
    if (!this.config.siteUrl) {
      const msg = 'FATAL: SITE_URL is not set. The agent cannot run health checks without a target URL. Set the SITE_URL repository variable (e.g. https://thestrandbrand.com) and re-run.';
      console.error(msg);
      return { success: false, skipped: true, reason: 'no-site-url', error: msg };
    }

    // Load remote state (no-op with the local-file fallback).
    await this.state.initSupabase();

    // Log adapter modes once per run, before anything is sent.
    this.logAdapterSummary();

    console.log(`[${new Date().toISOString()}] Starting health check...`);

    // 1. Run health checks
    const results = await this.healthChecker.runHealthChecks();
    const summary = this.healthChecker.getSummary();
    console.log(`Health check: ${summary.passed}/${summary.total} passed, ${summary.criticalFailed} critical failures`);

    // 2. Process results for incidents
    const newIncidents = await this.incidentDetector.processHealthResults(results);

    // 3. Handle each new confirmed incident
    for (const incident of newIncidents) {
      await this.handleIncident(incident);
    }

    // 4. Check for customer SMS delay (send "down" after delay)
    await this.checkCustomerSmsDelay();

    // 5. Re-check previously failing incidents that might have recovered
    await this.checkRecovery();

    // 6. Persist state (Supabase when configured, local file otherwise)
    await this.state.flush();

    return { success: true, summary, newIncidents: newIncidents.length };
  }

  async handleIncident(incident) {
    console.log(`[${incident.id}] Handling new incident: ${incident.trigger} (${incident.severity})`);

    // Send immediate admin alerts
    await this.notifier.sendAdminAlert(incident, 'detected', { url: incident.triggerDetails?.url });
    await this.notifier.sendAdminAlert(incident, 'confirmed');

    // Update status to analyzing
    this.state.updateIncident(incident.id, { status: 'analyzing' });

    // 4. Analyze root cause
    const analysis = await this.analyzer.analyze(incident);
    this.state.updateIncident(incident.id, { status: 'analyzed', analysis });

    // Send analysis summary to admins
    await this.notifier.sendAdminAlert(incident, 'analyzing', {
      cause: analysis.selected?.cause,
      solution: analysis.selected?.solution?.description || analysis.selected?.selectedSolution?.description,
    });

    // 5. Execute fix (if auto-fix enabled)
    if (this.config.autoFixEnabled) {
      await this.executeFixWithRetry(incident, analysis);
    } else {
      this.state.updateIncident(incident.id, { status: 'needs-approval', analysis });
      await this.notifier.sendAdminAlert(incident, 'needs_approval', {
        area: incident.protectedArea ? 'protected' : 'standard',
      });
    }
  }

  async executeFixWithRetry(incident, analysis) {
    const maxAttempts = this.config.incident.maxFixAttempts;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      console.log(`[${incident.id}] Fix attempt ${attempt}/${maxAttempts}`);

      this.state.updateIncident(incident.id, { fixAttempts: attempt, status: 'fixing' });
      await this.notifier.sendAdminAlert(incident, 'fixing', { action: analysis.selected?.solution?.action || 'unknown' });

      try {
        const fixResult = await this.fixEngine.executeFix(incident, analysis);

        // AI code fixes are PR-only: nothing was deployed, so
        // there is nothing to verify and nothing to roll back.
        // A human reviews and merges the fix/incident-<id> PR.
        if (fixResult.action === 'pr-created') {
          this.state.updateIncident(incident.id, { status: 'needs-approval', fixResult });
          await this.notifier.sendAdminAlert(incident, 'needs_approval', {
            area: 'ai-pr-created',
            branch: fixResult.branch,
            prUrl: fixResult.prUrl,
          });
          await this.writeIncidentReport(incident, analysis, fixResult, { healthy: null, note: 'PR-only fix, not deployed' });
          return { success: true, fixResult };
        }

        // Verify fix
        const verification = await this.fixEngine.verifyFix(incident);

        if (verification.healthy) {
          // Success!
          this.state.updateIncident(incident.id, { status: 'fixed', fixResult, verification });
          await this.notifier.sendAdminAlert(incident, 'fixed', { action: fixResult.action });

          // Send customer "fixed" SMS if "down" was sent
          await this.sendCustomerFixedSms(incident);

          // Write incident report
          await this.writeIncidentReport(incident, analysis, fixResult, verification);
          return { success: true, fixResult };
        } else {
          // Fix deployed but health checks still fail - rollback
          console.log(`[${incident.id}] Fix deployed but health checks fail, rolling back...`);
          await this.rollbackAndMarkNeedsHuman(incident, fixResult);
          return { success: false, rolledBack: true };
        }
      } catch (e) {
        console.error(`[${incident.id}] Fix attempt ${attempt} failed:`, e.message);
        this.state.updateIncident(incident.id, { lastFixError: e.message });

        if (attempt === maxAttempts) {
          await this.escalateToHuman(incident, e);
          return { success: false, escalated: true };
        }
        // Wait before retry
        await new Promise(r => setTimeout(r, 30000 * attempt));
      }
    }
  }

  async rollbackAndMarkNeedsHuman(incident, fixResult) {
    try {
      await this.fixEngine.rollback(incident);
      this.state.updateIncident(incident.id, { status: 'needs-human', rolledBack: true });
      await this.notifier.sendAdminAlert(incident, 'rolled_back');
      await this.notifier.sendAdminAlert(incident, 'needs_human', { area: 'post-fix-verification-failed' });
    } catch (e) {
      console.error(`[${incident.id}] Rollback also failed:`, e.message);
      this.state.updateIncident(incident.id, { status: 'needs-human', rollbackFailed: true, rollbackError: e.message });
      await this.notifier.sendAdminAlert(incident, 'needs_human', { area: 'rollback-failed' });
    }
  }

  async escalateToHuman(incident, error) {
    this.state.updateIncident(incident.id, { status: 'needs-human', escalated: true, escalationError: error.message });
    await this.notifier.sendAdminAlert(incident, 'needs_human', { area: `max-fix-attempts-exceeded (${error.message})` });
  }

  async checkCustomerSmsDelay() {
    const incidents = this.state.getRecentIncidents(20);
    const delayMs = this.config.sms.customerSmsDelayMinutes * 60 * 1000;

    for (const incident of incidents) {
      if (incident.status !== 'confirmed' && incident.status !== 'analyzing' && incident.status !== 'fixing') continue;

      const elapsed = Date.now() - new Date(incident.createdAt).getTime();
      if (elapsed >= delayMs) {
        // Check if incident affects customers (site down or checkout broken)
        const affectsCustomers = incident.trigger === 'checkout' || incident.severity === 'critical';
        if (affectsCustomers) {
          const customers = await this.notifier.getAffectedCustomers(incident);
          if (customers.length > 0) {
            await this.notifier.sendCustomerAlerts(incident, customers, 'down');
          }
        }
      }
    }
  }

  async checkRecovery() {
    const incidents = this.state.getRecentIncidents(20);

    for (const incident of incidents) {
      if (!['confirmed', 'analyzing', 'fixing', 'analyzed'].includes(incident.status)) continue;

      // Re-run health check for this specific trigger
      const results = await this.healthChecker.runHealthChecks();
      const triggerResult = results.find(r => r.name === incident.trigger);

      if (triggerResult?.success) {
        console.log(`[${incident.id}] ${incident.trigger} recovered!`);
        this.state.updateIncident(incident.id, { status: 'recovered', recoveredAt: new Date().toISOString() });

        // If we sent "down" SMS, send "fixed"
        if (incident.smsSent?.customer?.down?.length > 0) {
          await this.sendCustomerFixedSms(incident);
        }

        // If we were in the middle of fixing, mark as fixed
        if (['fixing', 'analyzed'].includes(incident.status)) {
          await this.notifier.sendAdminAlert(incident, 'fixed', { action: 'auto-recovery' });
        }
      }
    }
  }

  async sendCustomerFixedSms(incident) {
    const customers = await this.notifier.getAffectedCustomers(incident);
    if (customers.length > 0) {
      await this.notifier.sendCustomerAlerts(incident, customers, 'fixed');
    }
  }

  async writeIncidentReport(incident, analysis, fixResult, verification) {
    const fs = await import('fs');
    const path = await import('path');

    const dir = this.config.paths.incidentsDir;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const report = `# Incident Report: ${incident.id}

**Status:** ${incident.status}
**Trigger:** ${incident.trigger}
**Severity:** ${incident.severity}
**Protected Area:** ${incident.protectedArea ? 'YES' : 'NO'}
**Created:** ${incident.createdAt}
**Resolved:** ${new Date().toISOString()}
**Fix Attempts:** ${incident.fixAttempts}

## Root Cause Analysis
**Method:** ${analysis.method}
**Selected Cause:** ${analysis.selected?.cause}
**Reasoning:** ${analysis.reasoning}
**Risk Level:** ${analysis.riskLevel}

### All Candidates Considered
${analysis.candidates?.map((c, i) => `
#### ${i + 1}. ${c.cause}
- **Confidence:** ${c.confidence}
- **Reasoning:** ${c.reasoning}
- **Solutions:**
${c.solutions?.map(s => `  - ${s.action}: ${s.description} (risk: ${s.risk})`).join('\n')}
`).join('') || 'None'}

## Fix Applied
**Action:** ${fixResult.action}
**Branch:** ${fixResult.branch || 'N/A'}
**Deploy Result:** ${fixResult.deployResult ? JSON.stringify(fixResult.deployResult) : 'N/A'}

## Verification
**Healthy:** ${verification.healthy}
**Details:** ${JSON.stringify(verification)}

## Prevention Steps
- Add monitoring for ${incident.trigger}
- Review deployment process for ${analysis.selected?.cause}
- Consider adding automated regression test for this scenario
`;

    const filePath = path.join(dir, `${incident.id}.md`);
    fs.writeFileSync(filePath, report);
    console.log(`[${incident.id}] Incident report written to ${filePath}`);
  }
}

// CLI entry point
export async function main() {
  const agent = new SiteReliabilityAgent();
  const result = await agent.runOnce();
  console.log('Agent run complete:', result);
  return result;
}

// Allow running directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => {
    console.error('Agent failed:', e);
    process.exit(1);
  });
}

export default SiteReliabilityAgent;