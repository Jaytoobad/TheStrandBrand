# Site Reliability Agent — Setup Guide

This guide walks through configuring the autonomous site reliability agent for TheStrandBrand.

---

## 1. Prerequisites

- Node.js 18+
- Access to the repository
- Supabase project (already configured)
- Vercel project (already configured)
- AI provider API key (OpenAI, Anthropic, or compatible)
- SMS provider account (sasusun.com or compatible)

---

## 2. Environment Variables

Copy `.env.example` to `.env` and fill in **all** values:

```bash
cp .env.example .env
```

### Kill Switch & Safety
| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SITE_AGENT_ENABLED` | Yes | `false` | Master kill switch. Set `true` to enable agent. |
| `AUTO_FIX_ENABLED` | Yes | `false` | Allow automatic fixes (rollback + AI patches). |
| `AUTO_FIX_PROTECTED_AREAS` | No | `false` | If `true`, allow fixes touching payments/orders/auth. **Keep false unless emergency.** |

### AI Configuration
| Variable | Required | Description |
|----------|----------|-------------|
| `AI_API_KEY` | Yes | API key for AI provider (OpenAI, Anthropic, etc.) |
| `AI_MODEL` | Yes | Model name (e.g., `gpt-4o`, `claude-3-5-sonnet-20241022`) |
| `AI_PROVIDER` | No | `openai` or `anthropic` (default: `openai`) |
| `AI_MAX_TOKENS` | No | Max tokens per request (default: `4000`) |
| `AI_TEMPERATURE` | No | Temperature for AI responses (default: `0.1`) |
| `AI_SPENDING_LIMIT_USD` | No | Hard monthly spend cap in USD (default: `50`) |

### Git / Deploy / Rollback
| Variable | Required | Description |
|----------|----------|-------------|
| `GITHUB_TOKEN` | Yes | GitHub PAT with `repo` scope for creating branches/PRs. |
| `GITHUB_REPO` | Yes | Owner/repo (e.g., `thestrandbrand/the-strand-brand`) |
| `VERCEL_TOKEN` | Yes | Vercel CLI token (`vercel login` → `vercel token create`) |
| `VERCEL_ORG_ID` | Yes | Vercel organization ID (`vercel inspect <deployment>`) |
| `VERCEL_PROJECT_ID` | Yes | Vercel project ID (`vercel inspect <deployment>`) |
| `VERCEL_PROJECT_NAME` | No | Vercel project name (default: `thestrandbrand`) |

### SMS (sasusync.com)
| Variable | Required | Description |
|----------|----------|-------------|
| `SMS_PROVIDER` | Yes | `sasusync` (only supported provider) |
| `SMS_API_KEY` | Yes | API key from sasusync.com dashboard |
| `SMS_SENDER_ID` | Yes | Approved sender ID (e.g., `StrandBrand`) |
| `SMS_ADMIN_NUMBERS` | Yes | Comma-separated E.164 admin phones (e.g., `+15551234567,+15557654321`) |
| `CUSTOMER_SMS_DELAY_MINUTES` | No | Delay before customer "down" SMS (default: `5`) |
| `SMS_DAILY_CAP` | No | Max SMS per day (default: `100`) |
| `SMS_PER_INCIDENT_CAP` | No | Max SMS per incident (default: `10`) |
| `SMS_OPT_OUT_KEYWORDS` | No | Comma-separated opt-out words (default: `STOP,UNSUBSCRIBE`) |

### Thresholds & Timing
| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `HEALTH_CHECK_INTERVAL_MS` | No | `300000` | Health check interval (5 min) |
| `INCIDENT_CONFIRMATION_THRESHOLD` | No | `3` | Consecutive failures before incident confirmed |
| `INCIDENT_COOLDOWN_MS` | No | `3600000` | Cooldown before new incident for same endpoint (1 hr) |
| `MAX_FIX_ATTEMPTS` | No | `3` | Max auto-fix attempts per incident |
| `ROLLBACK_VERIFICATION_WAIT_MS` | No | `60000` | Wait after rollback before health check (1 min) |
| `FIX_VERIFICATION_WAIT_MS` | No | `120000` | Wait after fix deploy before health check (2 min) |

### Target URLs (already set in .env.example)
| Variable | Default |
|----------|---------|
| `SITE_URL` | `https://thestrandbrand.com` |
| `CHECKOUT_URL` | `https://thestrandbrand.com/checkout` |
| `ADMIN_URL` | `https://thestrandbrand.com/admin` |
| `API_HEALTH_URL` | `https://thestrandbrand.com/api/health` |

---

## 3. AI Provider Setup

1. **Get API Key**
   - OpenAI: https://platform.openai.com/api-keys
   - Anthropic: https://console.anthropic.com/settings/keys

2. **Set Spending Limit**
   - OpenAI: Settings → Billing → Hard limit → set to `$50` (or your `AI_SPENDING_LIMIT_USD`)
   - Anthropic: Settings → Billing → Monthly spend limit

3. **Verify Model Access**
   - Ensure your account has access to the model in `AI_MODEL`

---

## 4. SMS Provider Setup (sasusync.com)

1. **Create Account** → https://sasusync.com
2. **Get API Key** → Dashboard → API Keys
3. **Register Sender ID** → Dashboard → Sender IDs → Request `StrandBrand` (or your brand name)
   - Approval may take 24–48 hours
4. **Test Credentials**
   ```bash
   node scripts/test-sms.mjs
   ```
   (Update the script with your API key and a test number first)

5. **Add Admin Numbers** → `SMS_ADMIN_NUMBERS` in `.env` (E.164 format: `+15551234567`)

---

## 5. GitHub Token Setup

1. Go to https://github.com/settings/tokens (classic) or https://github.com/settings/personal-access-tokens/new (fine-grained)
2. Create token with `repo` scope (full repo access)
3. Copy to `GITHUB_TOKEN`

---

## 6. Vercel Token Setup

1. Install Vercel CLI: `npm i -g vercel`
2. Login: `vercel login`
3. Create token: `vercel token create "site-agent"`
4. Get org/project IDs:
   ```bash
   vercel inspect <deployment-url>
   # Look for "Organization ID" and "Project ID"
   ```
5. Add to `.env`: `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_PROJECT_NAME`

---

## 7. Test the Agent

### Dry Run (SMS logs only, no real sends)
```bash
# Ensure SITE_AGENT_ENABLED=false, AUTO_FIX_ENABLED=false
node site-agent/simulate.js outage
node site-agent/simulate.js bug
node site-agent/simulate.js recovery
node site-agent/simulate.js all
```

### Live Test (with real SMS)
1. Set `SITE_AGENT_ENABLED=true` in `.env`
2. Set `AUTO_FIX_ENABLED=false` (observe only)
3. Run simulation:
   ```bash
   node site-agent/simulate.js outage
   ```
4. Check admin phones for "down" SMS
5. Verify incident created in `site-agent/incidents/`

---

## 8. Enable Auto-Fix (Production)

**Only after dry-run validation:**

1. Set `AUTO_FIX_ENABLED=true`
2. Keep `AUTO_FIX_PROTECTED_AREAS=false`
3. Monitor first few incidents closely
4. Review fix branches/PRs before merge (agent creates `fix/incident-<id>` branches)

---

## 9. Scheduling (Choose One)

### Option A: GitHub Actions (Recommended)
Create `.github/workflows/site-agent.yml`:
```yaml
name: Site Reliability Agent
on:
  schedule:
    - cron: '*/5 * * * *'  # Every 5 minutes
  workflow_dispatch:
jobs:
  run-agent:
    runs-on: ubuntu-latest
    env:
      # All env vars from .env as GitHub Secrets
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: npm ci
      - run: node site-agent/index.js
```

Add all `.env` variables as **GitHub Secrets** (Settings → Secrets → Actions).

### Option B: Vercel Cron
Add to `vercel.json`:
```json
{
  "crons": [
    {
      "path": "/api/site-agent",
      "schedule": "*/5 * * * *"
    }
  ]
}
```
Create `api/site-agent.js` that calls the agent.

### Option C: Standalone Server
```bash
# Run continuously
node site-agent/index.js --daemon
```

---

## 10. Monitoring & Logs

- **Incident files**: `site-agent/incidents/INC-<timestamp>-<id>.json`
- **State file**: `site-agent/incidents/state.json` (failure counts, cooldowns)
- **SMS logs**: Console output (dry-run) or sasusync dashboard (live)
- **Agent logs**: Stdout/stderr from scheduled runs

---

## 11. Rollback Procedure (Manual)

If agent causes issues:
```bash
# Disable immediately
export SITE_AGENT_ENABLED=false

# Or via GitHub Actions: disable workflow
# Or Vercel: remove cron
```

---

## 12. File Reference

| File | Purpose |
|------|---------|
| `site-agent/config.js` | All configuration with env defaults |
| `site-agent/index.js` | Main orchestrator (`SiteReliabilityAgent`) |
| `site-agent/lib/health-checker.js` | HTTP health checks |
| `site-agent/lib/incident-detector.js` | Failure tracking & confirmation |
| `site-agent/lib/state.js` | Persistent state (failures, cooldowns) |
| `site-agent/lib/sms-adapter.js` | SMS provider abstraction |
| `site-agent/lib/analyzer.js` | AI root-cause analysis |
| `site-agent/lib/fix-engine.js` | Rollback + fix branch + deploy |
| `site-agent/lib/notifier.js` | Admin/customer SMS notifications |
| `site-agent/simulate.js` | Incident simulation CLI |
| `site-agent/tests/` | Vitest test suite |
| `scripts/test-sms.mjs` | SMS provider test script |

---

## 13. Support

- Check `site-agent/incidents/` for incident history
- Review SMS delivery in sasusync dashboard
- Check GitHub Actions / Vercel logs for run history
- Agent respects `SITE_AGENT_ENABLED=false` instantly — no redeploy needed