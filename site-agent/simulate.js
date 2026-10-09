// site-agent/simulate.js
// Simulation command that fakes an outage and a bug and runs the whole flow in dry-run mode.
// Usage: node site-agent/simulate.js [scenario]
// Scenarios: outage, bug, protected, recovery, all

import { SiteReliabilityAgent } from './index.js';
import { StateManager } from './lib/state.js';
import { DryRunSmsAdapter } from './lib/sms-adapter.js';
import fs from 'fs';
import path from 'path';

const SCENARIOS = {
  outage: 'Simulates complete site outage (all health checks fail)',
  bug: 'Simulates a code bug on checkout page only',
  protected: 'Simulates an incident in a protected area (checkout/payment)',
  recovery: 'Simulates auto-recovery after outage',
  all: 'Runs all scenarios sequentially',
};

function createConfig(overrides = {}) {
  return {
    enabled: true,
    autoFixEnabled: false, // Dry-run: diagnose and alert only
    autoFixProtectedAreas: false,
    incident: { confirmationThreshold: 2, maxFixAttempts: 2 }, // Lower threshold for demo
    healthChecks: {
      urls: [
        { path: '/', name: 'home', critical: true },
        { path: '/shop', name: 'shop', critical: true },
        { path: '/product/test', name: 'product', critical: true, expectRedirect: true },
        { path: '/cart', name: 'cart', critical: true },
        { path: '/checkout', name: 'checkout', critical: true },
      ],
      timeoutMs: 5000,
      retries: 0,
      retryDelayMs: 100,
    },
    sms: {
      provider: 'dry-run',
      apiKey: '',
      senderId: 'StrandBrand',
      baseUrl: 'https://sms.sasusync.com/api/v1',
      adminPhone: '+233541988028',
      alternateAdminPhone: '+233541988029',
      customerSmsDelayMinutes: 0, // Instant for demo
      maxRecipientsPerIncident: 10,
      dailySmsCap: 100,
      customerOrderWindowDays: 30,
    },
    git: {
      repoUrl: 'https://github.com/Jaytoobad/TheStrandBrand.git',
      mainBranch: 'main',
      deployToken: 'demo-deploy-token',
      rollbackToken: 'demo-rollback-token',
    },
    ai: {
      apiKey: '',
      model: 'gpt-4o-mini',
      dailyCostCapUsd: 10,
      maxTokensPerRequest: 4000,
    },
    supabase: {
      url: '',
      serviceRoleKey: '',
    },
    siteUrl: 'https://thestrandbrand.com',
    paths: {
      incidentsDir: './site-agent/incidents',
      stateFile: './site-agent/simulation-state.json',
    },
    limits: {
      maxIncidentsPerDay: 50,
      maxFixAttemptsPerIncident: 3,
      maxAnalysisRetries: 2,
    },
    ...overrides,
  };
}

async function runScenario(name, config, mockFetch) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`SCENARIO: ${name.toUpperCase()}`);
  console.log(`DESCRIPTION: ${SCENARIOS[name]}`);
  console.log(`${'='.repeat(60)}\n`);

  // Reset fetch mock
  global.fetch = mockFetch;

  // The incident threshold is reached by consecutive failures, so a single
  // run can never confirm an incident. Run enough times to cross it.
  const runs = Math.max(1, config.incident.confirmationThreshold + 1);
  let lastAgent = null;
  for (let i = 0; i < runs; i += 1) {
    // Fresh state per run would erase the failure counter, so keep the file
    // across runs and only clear it before the first one.
    const stateFile = config.paths.stateFile;
    if (i === 0 && fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
    const stateManager = new StateManager({ stateFile });
    const agent = new SiteReliabilityAgent({ config });
    lastAgent = agent;
    await agent.runOnce();
  }

  const stateManager = new StateManager({ stateFile: config.paths.stateFile });
  const result = { success: true, summary: 'see above' };

  // Print incidents
  const incidents = stateManager.getRecentIncidents(5);
  console.log(`\nIncidents in state: ${incidents.length}`);
  for (const inc of incidents) {
    console.log(`  - ${inc.id}: ${inc.trigger} (${inc.status}) - ${inc.severity}`);
    console.log(`    SMS sent: admin=${inc.smsSent.admin.length}, customer down=${inc.smsSent.customer.down.length}, fixed=${inc.smsSent.customer.fixed.length}`);
  }

  // Print SMS sent (from dry-run adapter)
  const smsAdapter = lastAgent.smsAdapter;
  if (smsAdapter.getSentMessages) {
    const messages = smsAdapter.getSentMessages();
    console.log(`\nSMS Messages sent (${messages.length}):`);
    for (const msg of messages) {
      console.log(`  [${msg.metadata?.type || 'unknown'}] to=${msg.to}: ${msg.message.slice(0, 80)}...`);
    }
  }

  // Print incident reports
  const incidentsDir = config.paths.incidentsDir;
  if (fs.existsSync(incidentsDir)) {
    const files = fs.readdirSync(incidentsDir).filter(f => f.endsWith('.md'));
    for (const file of files) {
      console.log(`\n--- Incident Report: ${file} ---`);
      console.log(fs.readFileSync(path.join(incidentsDir, file), 'utf-8').slice(0, 500) + '...');
    }
  }

  return { result, incidents, stateManager };
}

async function simulateOutage() {
  console.log('\n🔴 SIMULATING: Complete site outage (all pages return 500)');
  let callCount = 0;
  const mockFetch = vi.fn().mockImplementation(() => {
    callCount++;
    return Promise.resolve({ ok: false, status: 500 });
  });

  const config = createConfig();
  await runScenario('outage', config, mockFetch);
}

async function simulateBug() {
  console.log('\n🐛 SIMULATING: Code bug on checkout page only (returns 500, others 200)');
  const mockFetch = vi.fn().mockImplementation((url) => {
    if (url.includes('/checkout')) {
      return Promise.resolve({ ok: false, status: 500 });
    }
    return Promise.resolve({ ok: true, status: 200 });
  });

  const config = createConfig();
  await runScenario('bug', config, mockFetch);
}

async function simulateProtected() {
  console.log('\n🔒 SIMULATING: Protected area incident (checkout/payment - requires approval)');
  const mockFetch = vi.fn().mockImplementation((url) => {
    if (url.includes('/checkout')) {
      return Promise.resolve({ ok: false, status: 500 });
    }
    return Promise.resolve({ ok: true, status: 200 });
  });

  const config = createConfig({ autoFixEnabled: false, autoFixProtectedAreas: false });
  await runScenario('protected', config, mockFetch);
}

async function simulateRecovery() {
  console.log('\n🟢 SIMULATING: Auto-recovery (site was down, now healthy)');
  let callCount = 0;
  const mockFetch = vi.fn().mockImplementation(() => {
    callCount++;
    // Fail for the first two runs (5 checks x 2 runs = 10 calls), then
    // recover. The threshold is 2, so the first run confirms the incident
    // and the second keeps it open; the third run sees a healthy site.
    if (callCount <= 10) {
      return Promise.resolve({ ok: false, status: 500 });
    }
    return Promise.resolve({ ok: true, status: 200 });
  });

  const config = createConfig({ incident: { confirmationThreshold: 2, maxFixAttempts: 2 } });
  const stateFile = config.paths.stateFile;

  // Run 3 times to trigger incident.
  // NOTE: do NOT reset the state file between runs. The incident threshold is
  // reached by consecutive failures accumulating across runs, so wiping state
  // here made every scenario report "0 new incidents" regardless of what the
  // mock returned.
  console.log('--- Phase 1: Triggering incident ---');
  for (let i = 0; i < 3; i++) {
    global.fetch = mockFetch;
    const stateManager = new StateManager({ stateFile });
    const agent = new SiteReliabilityAgent({ config });
    await agent.runOnce();
  }

  // Now run with healthy responses
  console.log('\n--- Phase 2: Site recovered ---');
  mockFetch.mockImplementation(() => Promise.resolve({ ok: true, status: 200 }));

  const stateManager = new StateManager({ stateFile });
  const agent = new SiteReliabilityAgent({ config });
  await agent.runOnce();

  const incidents = stateManager.getRecentIncidents(10);
  console.log(`\nIncidents after recovery: ${incidents.length}`);
  for (const inc of incidents) {
    console.log(`  - ${inc.id}: ${inc.trigger} (${inc.status})`);
  }
}

async function simulateAll() {
  console.log('\n🎬 RUNNING ALL SCENARIOS\n');
  await simulateOutage();
  await simulateBug();
  await simulateProtected();
  await simulateRecovery();
  console.log('\n✅ ALL SCENARIOS COMPLETE');
}

async function main() {
  const scenario = process.argv[2] || 'all';
  
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║         Site Reliability Agent - SIMULATION MODE            ║
║                                                              ║
║  This runs the agent in dry-run mode with fake health       ║
║  checks. No real SMS sent, no real deploys, no real fixes.  ║
╚══════════════════════════════════════════════════════════════╝
  `);

  if (!SCENARIOS[scenario]) {
    console.log('Unknown scenario. Available:');
    for (const [key, desc] of Object.entries(SCENARIOS)) {
      console.log(`  ${key}: ${desc}`);
    }
    process.exit(1);
  }

  // Mock vitest's vi.fn for standalone use. The wrapper reads its current
  // implementation from a mutable slot so mockImplementation/mockResolvedValue
  // actually change what the function returns — without that, simulate.js
  // silently kept calling the first implementation forever.
  global.vi = {
    fn: (impl) => {
      let current = impl;
      const fn = (...args) => current(...args);
      fn.mockImplementation = (newImpl) => { current = newImpl; return fn; };
      fn.mockResolvedValue = (val) => { current = () => Promise.resolve(val); return fn; };
      fn.mockRejectedValue = (err) => { current = () => Promise.reject(err); return fn; };
      fn.mockCalls = [];
      fn.mockReset = () => { current = impl; fn.mockCalls = []; };
      const wrapped = (...args) => {
        wrapped.mockCalls.push(args);
        return current(...args);
      };
      wrapped.mockImplementation = fn.mockImplementation;
      wrapped.mockResolvedValue = fn.mockResolvedValue;
      wrapped.mockRejectedValue = fn.mockRejectedValue;
      wrapped.mockCalls = fn.mockCalls;
      wrapped.mockReset = fn.mockReset;
      return wrapped;
    },
  };

  switch (scenario) {
    case 'outage':
      await simulateOutage();
      break;
    case 'bug':
      await simulateBug();
      break;
    case 'protected':
      await simulateProtected();
      break;
    case 'recovery':
      await simulateRecovery();
      break;
    case 'all':
      await simulateAll();
      break;
  }

  console.log('\n📋 Simulation complete. Check ./site-agent/incidents/ for reports.');
  console.log('📋 Check ./site-agent/simulation-state.json for persisted state.\n');
}

main().catch(e => {
  console.error('Simulation failed:', e);
  process.exit(1);
});