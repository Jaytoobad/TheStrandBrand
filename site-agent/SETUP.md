# Site Reliability Agent — Setup

Status: **OFF**. Everything in `site-agent/` is inert until the
owner turns it on. Merging any of it to `main` starts nothing.

## How to switch the agent on (owner only)

1. **Apply the state migration** (one time, owner only):
   `supabase db push` (or paste `supabase/migrations/0025_site_agent_state.sql`
   into the Supabase SQL editor). It creates the agent state tables
   with RLS on and zero public access. Until it is applied, the
   agent keeps state in a local JSON file (tests and dry-run work
   this way).
2. Add the **variables and secrets** below (GitHub: repo Settings
   → Variables and secrets). Unset keys mean dry-run: nothing is
   sent, nothing is deployed.
3. Add repository variable **`SITE_AGENT_ENABLED` = `true`**.
   `.github/workflows/site-agent.yml` (every 5 minutes + manual
   run) runs ONLY when this variable is exactly the string `true`.
   The agent itself has the same kill switch, so there are two
   independent gates.
4. Optional: `AI_ENABLED` = `true` plus `GEMINI_API_KEY` for
   Gemini root-cause analysis. Without them the agent uses
   rule-based analysis.
5. Optional: `AUTO_FIX_ENABLED` = `true` to let the agent fix.
   Fixes are PR-only (`AI_PATCH_MODE` = `pr_only`): the agent
   opens `fix/incident-<id>` as a pull request and never
   auto-merges and never auto-deploys. Rollback via the Vercel
   API stays automatic.

## Repository variables (Settings → Variables and secrets → Variables)

| Variable | Purpose | Default in code |
| --- | --- | --- |
| `SITE_AGENT_ENABLED` | Master switch. Must be `true` | `false` |
| `AUTO_FIX_ENABLED` | Allow fixes at all | `false` |
| `AUTO_FIX_PROTECTED_AREAS` | Auto-fix protected areas (never recommended) | `false` |
| `INCIDENT_CONFIRMATION_THRESHOLD` | Consecutive failures before an incident | `3` |
| `MAX_FIX_ATTEMPTS` | Fix attempts per incident before human | `3` |
| `SITE_URL` | Site to health-check | **none — must be set** |
| `SMS_PROVIDER` | `sasusync` or `dry-run` | `dry-run` |
| `SASUSYNC_SENDER_ID` | Approved sender ID (alphanumeric, ≤11 chars) | `StrandBrand` |
| `CUSTOMER_SMS_DELAY_MINUTES` | Wait before customer "down" SMS | `5` |
| `CUSTOMER_SMS_ENABLED` | Send outage SMS to customers (`false` until privacy policy covers it) | `false` |
| `MAX_SMS_RECIPIENTS_PER_INCIDENT` | Cap per incident | `100` |
| `DAILY_SMS_CAP` | Cap per day (admin + customer) | `500` |
| `CUSTOMER_ORDER_WINDOW_DAYS` | Orders window for customer SMS | `30` |
| `SMS_LOW_BALANCE_THRESHOLD` | SasuSync low-balance alert | `50` |
| `SMS_OPT_OUT_PHONES` | Comma-separated numbers that never get SMS | (empty) |
| `EMAIL_FROM` | Brevo verified sender address | (empty) |
| `EMAIL_FROM_NAME` | Brevo sender name | `StrandBrand Alerts` |
| `ADMIN_EMAILS` | Comma-separated alert recipients | (empty) |
| `EMAIL_DRY_RUN` | `true` = log only | `true` |
| `VERCEL_ROLLBACK_WINDOW_MINUTES` | How soon after a deploy a rollback is allowed | `60` |
| `GIT_REPO_URL` | Repo for fix branches/PRs | (empty) |
| `AI_ENABLED` | Enable Gemini analysis | `false` |
| `AI_PROVIDER` | `gemini` | `gemini` |
| `GEMINI_MODEL` | Free-tier model name | `gemini-3.5-flash` |
| `AI_PATCH_MODE` | `pr_only` (only supported value) | `pr_only` |
| `AI_DAILY_CALL_CAP` | Hard daily cap on AI calls | `50` |
| `AI_DAILY_COST_CAP_USD` | Daily cost cap | `10` |
| `AI_REQUESTS_PER_MINUTE` | Sliding-window rate limit | `10` |
| `AI_MAX_RETRIES` / `AI_BACKOFF_BASE_MS` | 429 retry policy | `3` / `1000` |
| `SUPABASE_URL` | Project URL for health check + gateway base | (empty) |
| `SITE_AGENT_GATEWAY_URL` | Supabase project URL for gateway function | (empty) |

## Repository secrets (Settings → Variables and secrets → Secrets)

| Secret | Where from |
| --- | --- |
| `SASUSYNC_API_KEY` | https://sms.sasusync.com |
| `ADMIN_PHONE` | Primary admin phone |
| `ALTERNATE_ADMIN_PHONE` | Alternate admin phone |
| `BREVO_AGENT_API_KEY` | https://brevo.com (transactional) |
| `VERCEL_TOKEN` | Vercel API token (rollback scope, this project) |
| `VERCEL_PROJECT_ID` / `VERCEL_ORG_ID` | Vercel project/team IDs |
| `DEPLOY_TOKEN` | Fine-grained GitHub token (below) |
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey (free tier) |
| `SITE_AGENT_GATEWAY_TOKEN` | Generate locally: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |

## Phone numbers

Format **`233XXXXXXXXX`** — 12 digits, no `+`, no leading
`0` (Ghana only). The agent normalises `+233XXXXXXXXX`
and `0XXXXXXXXX` automatically and rejects anything else.

## Tokens, scope and safety

- **`DEPLOY_TOKEN`**: fine-grained GitHub personal access
  token, this repository only, with `Contents: read and
  write` and `Pull requests: read and write`. Never reuse
  an account-wide or other-repo token.
- **`VERCEL_TOKEN`**: API token scoped to this project.
  Used only for rollback (`POST /v1/projects/{id}/rollback/{deploymentId}`,
  `teamId` query param).
- **`SITE_AGENT_GATEWAY_TOKEN`**: Narrow bearer token for the
  `site-agent-gateway` Edge Function. Generate locally
  (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`),
  set as a GitHub secret, and deploy the function with
  `supabase secrets set SITE_AGENT_GATEWAY_TOKEN=<token>`.
  The function runs with the service-role key internally;
  the token never leaves the gateway.
- **Protected areas** (payments, orders, auth, secrets,
  migrations, database, webhooks, PII) are never auto-fixed
  unless `AUTO_FIX_PROTECTED_AREAS=true` — leave it `false`.
- **Customer SMS** uses the gateway's `recent_customer_phones`
  action: a minimal read of de-duplicated phone numbers from
  paid orders in the configured window. No names, emails,
  or order data leave the function.
- **Customer SMS kill switch** (`CUSTOMER_SMS_ENABLED`): defaults to
  false. When false, the agent never fetches customer phone numbers and
  never sends customer SMS. The gate opens only once the privacy policy
  covers outage SMS; admin SMS and email alerts are unaffected.
  Leave unset/false until then.
- Redaction: names, emails, phones and API keys are
  redacted before anything is sent to Gemini. Tests prove
  the request body never contains raw PII.

## SMS provider selection

`SMS_PROVIDER` is honoured. Default is `dry-run`.

| Value | Behaviour |
| --- | --- |
| `dry-run` (default) | SMS messages are logged only. Nothing is sent. |
| `sasusync` | Uses the real SasuSync adapter **only if** `SASUSYNC_API_KEY` is set. If the key is missing, the agent falls back to the dry-run adapter and logs a warning — it never crashes. |

So: to send real SMS, set `SMS_PROVIDER=sasusync` **and** provide the `SASUSYNC_API_KEY` secret. Either condition missing = dry-run.

## Git pushes and the DEPLOY_TOKEN

The agent pushes fix branches (`fix/incident-<id>`) using `DEPLOY_TOKEN`, embedded in the
remote URL for that push only. The token is never logged (push commands run with
`stdio: 'pipe'` and the URL is never printed).

- Pushes go **only** to branches matching `fix/incident-*`. Any push to `main` or any
  other branch is refused with an error.
- The workflow itself stays at `contents: read` — the token is the only credential the
  push needs, so the agent can create branches and PRs without write access to the repo.

## Agent state persistence

The agent keeps four kinds of state:

- **Incident records** (per incident: status, analysis, fix attempts, SMS sent flags).
- **Consecutive-failure counts** (per health check, used to confirm an incident).
- **Daily counters** (`smsCount`, `aiCalls`, `aiCostUsd`, `incidentsCount`, keyed by
  YYYY-MM-DD).
- **Vercel rollback limiter** (`rollbacks` array, checked for the "max 1 per hour" rule).

Where that state lives depends on what is configured:

| Backend | When | Where state lives |
| --- | --- | --- |
| Local file (default) | `SITE_AGENT_GATEWAY_URL`/`SITE_AGENT_GATEWAY_TOKEN` unset | `./site-agent/state.json` on the runner's disk |
| Supabase gateway (preferred) | `SITE_AGENT_GATEWAY_URL` + `SITE_AGENT_GATEWAY_TOKEN` set | `site_agent_kv` + `site_agent_incidents` rows in the gateway's Supabase project |
| Legacy direct Supabase | `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` set (deprecated) | Same tables, via the service-role key |

**On GitHub Actions the runner is ephemeral.** If you use the local-file backend, the
following reset every run:

- All incident records and failure counts.
- The daily SMS cap counter, AI call counter and AI cost counter (they are keyed by date,
  but the file is gone, so they start at 0).
- The Vercel rollback limiter (the "max 1 per hour" rule effectively never triggers).

That is not necessarily wrong — the caps are safety nets, and resetting them each run
means a fresh start — but it does mean:

- The daily SMS cap and AI cost cap cannot span runs.
- The rollback limiter cannot prevent a second rollback in the same hour if the state
  file is lost between runs.

**Options to make state survive across runs:**

1. **Actions cache** — cache `./site-agent/state.json` between runs (e.g.
   `actions/cache@v4` with a key like `site-agent-state`). Restores the file from the
   previous run when it exists. Cheap, no infra change, but the cache can be evicted.
2. **Supabase gateway table** — set `SITE_AGENT_GATEWAY_URL` and `SITE_AGENT_GATEWAY_TOKEN`
   and deploy the `site-agent-gateway` Edge Function. State then lives in Supabase and
   survives runner recycling. This is the recommended option and also enables customer
   outage SMS (the gateway exposes a narrow `recent_customer_phones` read).
3. **Legacy direct Supabase** — set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`.
   Deprecated (the service-role key would live in CI secrets); prefer the gateway.

Until one of these is set, the agent runs with local-file state and the caps/limiter
reset every run.

## Run it locally (dry-run)

```
node site-agent/simulate.js all     # outage, bug, protected, recovery
node site-agent/simulate.js outage  # one scenario
```

Simulation uses the dry-run SMS adapter and fake health
checks: no real SMS, no real email, no real deploy.

## Tests

```
npx vitest run
```
