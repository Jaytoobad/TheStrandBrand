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

  // Create fresh agent with clean state
  const stateFile = config.paths.stateFile;
  if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
  const stateManager = new StateManager({ stateFile });
  const agent = new SiteReliabilityAgent({ config });

  // Run the agent
  const result = await agent.runOnce();
  console.log(`\nResult: ${JSON.stringify(result, null, 2)}`);

  // Print incidents
  const incidents = stateManager.getRecentIncidents(5);
  console.log(`\nIncidents in state: ${incidents.length}`);
  for (const inc of incidents) {
    console.log(`  - ${inc.id}: ${inc.trigger} (${inc.status}) - ${inc.severity}`);
    console.log(`    SMS sent: admin=${inc.smsSent.admin.length}, customer down=${inc.smsSent.customer.down.length}, fixed=${inc.smsSent.customer.fixed.length}`);
  }

  // Print SMS sent (from dry-run adapter)
  const smsAdapter = agent.smsAdapter;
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
    // First 3 calls: failing, then healthy
    if (callCount <= 6) { // 2 checks * 3 runs = 6 failing calls
      return Promise.resolve({ ok: false, status: 500 });
    }
    return Promise.resolve({ ok: true, status: 200 });
  });

  const config = createConfig({ incident: { confirmationThreshold: 2, maxFixAttempts: 2 } });
  
  // Run 3 times to trigger incident
  console.log('--- Phase 1: Triggering incident ---');
  for (let i = 0; i < 3; i++) {
    global.fetch = mockFetch;
    const stateFile = config.paths.stateFile;
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
    const stateManager = new StateManager({ stateFile });
    const agent = new SiteReliabilityAgent({ config });
    await agent.runOnce();
  }

  // Now run with healthy responses
  console.log('\n--- Phase 2: Site recovered ---');
  mockFetch.mockImplementation(() => Promise.resolve({ ok: true, status: 200 }));
  
  const stateFile = config.paths.stateFile;
  const stateManager = new StateManager({ stateFile });
  const agent = new SiteReliabilityAgent({ config });
  await agent.runOnce();

  const incidents = stateManager.getRecentIncidents(5);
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

  // Mock vitest's vi.fn for standalone use
  global.vi = {
    fn: (impl) => {
      const fn = (...args) => impl(...args);
      fn.mockImplementation = (newImpl) => { fn.mockImpl = newImpl; return fn; };
      fn.mockResolvedValue = (val) => { fn.mockImpl = () => Promise.resolve(val); return fn; };
      fn.mockRejectedValue = (err) => { fn.mockImpl = () => Promise.reject(err); return fn; };
      fn.mockCalls = [];
      const original = fn;
      return function(...args) {
        original.mockCalls.push(args);
        return original.mockImpl ? original.mockImpl(...args) : original(...args);
      };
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