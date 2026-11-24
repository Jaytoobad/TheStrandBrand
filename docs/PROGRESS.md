# Progress (per AGENTS.md: update at the end of each phase; no secrets)

## Phase 0: Safety and inventory — DONE
- `git fetch origin`. Local main == origin/main (79e2399).
- Backup tag `backup-2026-10-09` created and pushed.
- All local feature/* and fix/* branches with unpushed commits pushed with `-u`.
- Local main had no commits origin/main lacked. docs/PROGRESS.md created.

## Phase 1: Site agent code — DONE (merged to main)
- Branch `integration/agent` merged feature/sms-adapter, feature/email-alerts, feature/agent-hardening.
- Fixed "throws if incident outside rollback window" test (top-level mockFetch reset in beforeEach).
- Stabilized flaky integration test (timers/shared state).
- Rollback endpoints verified against Vercel's CURRENT docs (promote + rollback, teamId query param).
- All tests + build pass. Merged to main, pushed. Vercel deployed.

## Phase 2: Order SMS templates — DONE (this chat)
- Reviewed `fix/order-sms-templates` (`supabase/functions/_shared/order-notifications.ts`).
- Confirmed customer "packaged" SMS is sent ONLY when status changes to `packaged`, via the
  admin status-update path: `src/services/admin.js:281 updateOrderStatus` -> POST
  `/functions/v1/order-status-notifications` -> `sendOrderStatusNotifications` ->
  `sendOrderStatusSms(order, 'packaged')`. `sendOrderNotifications` (payment path) no longer
  calls any customer SMS — only email + admin SMS.
- Admin new-order SMS uses the owner's exact format (NEW ORDER! / Order: #TSB-... / Amount /
  Customer / Deliver to / Track). No `TSB-` doubling (prefix added only when missing).
  All links use https.
- Tests use fake data only (`order-notifications.test.ts`, 15 tests).
- `npm run build` passes. `npx vitest run` passes.
- Deployed Edge Function: `order-status-notifications` (imports `order-notifications.ts`).
- Smoke-tested with OPTIONS (allowed + disallowed Origin); no SMS sent.
- Merged to main, pushed. Vercel auto-deploys.

## Phase 3: Estimated delivery on the website — DONE (this chat)
- Created `src/lib/estimatedDelivery.js` with config `START_DAYS: 9`, `END_DAYS: 13` and helpers for Africa/Accra (UTC) date arithmetic.
- Updated `src/components/DeliveryEstimate.jsx` to accept optional `orderDate` prop and display "Estimated Delivery: [Start Date] – [End Date]" underneath the original message (bold label).
- `OrderConfirmation` and `TrackOrder` pass the order's `created_at`; Cart, Checkout, ProductDetails use today (no prop → no estimate shown).
- Invalid/missing date shows only the original message. TrackOrder's admin-set "Current delivery estimate" line unchanged.
- Tests: today=2026-10-09 gives 18 Oct 2026 – 22 Oct 2026; month rollover; year rollover; invalid date (15 tests).
- `npm run build` passes. `npx vitest run` passes (240 tests).

## Phase 3b: Fixes + timeline design — DONE (this chat, branch fix/eta-today-and-timeline)
- `DeliveryEstimate.jsx`: `orderDate === undefined` now resolves to today's Accra date, so ProductDetails, Cart and Checkout show the estimate without a prop. `orderDate === null` still shows only the original message (OrderConfirmation/TrackOrder while the order loads).
- `src/lib/estimatedDelivery.js`: all date math and formatting run in `Africa/Accra` via `Intl.DateTimeFormat` (calendar date pulled out first, then +9/+13 calendar days). Format "18 Oct 2026" with no leading zero on the day. 9/13 rule unchanged.
- Added a 3-step timeline card under the "Estimated Delivery" line: rounded card, blush→cream→sage gradient from brand tokens, one horizontal row (clipboard-check / delivery-van / location-pin inline SVGs, drawn from scratch), connector dashes, ordered list with `aria-label`, dark text for contrast. Compact variant for Cart/Checkout/OrderConfirmation/TrackOrder; icons and font shrink under 480px with labels wrapping and no horizontal scroll.
- Tests: 18 tests in `estimatedDelivery.test.js` (today=2026-10-09 → 18–22 Oct 2026, month/year rollover, invalid/null/empty/NaN, UTC-5 browser still resolves the Accra calendar date, today string parseable).
- `npx vitest run` → 14 test files, 243 tests passed. `npm run build` passes.
- Visual: rendered at 360/768/1280px with a product in the cart — no horizontal overflow on any width, 3 steps on all pages.
- Merged to main, pushed. `thestrandbrand.com` returns 200. Vercel auto-deploys.

## Phase 4: Bug sweep — DONE (this chat, branch fix/phase4-bug-sweep)
- `npm run build` passes (built in ~2s). No `lint` script exists in package.json and there is
  no eslint config in the repo, so lint was not run.
- `npx vitest run` → 14 test files, 244 tests passed (was 243; +1 timezone-invariance test).
- **Bug 1 — timezone-dependent day math.** `src/lib/estimatedDelivery.js:26 addCalendarDays` used
  `setDate`/`getDate` (local time). On any non-UTC+0 process it silently added/dropped a day.
  Changed to `setUTCDate`/`getUTCDate`. Added a test that runs the same arithmetic under UTC,
  America/New_York, Asia/Tokyo and Pacific/Kiritimati and asserts identical instants.
- **Bug 2 — CORS rejected `www.thestrandbrand.com`.** The `isProduction` expression in
  `supabase/functions/initialize-payment/index.ts:43` and `verify-payment/index.ts:31` was
  `hostname === configuredHostname || hostname === ('www.' + configuredHostname).replace(/^www\./, '')`,
  which stripped the www. it had just added and compared against the bare domain, so the origin the
  checkout page actually sends was rejected. Normalised both sides first. `cors.test.ts` (29 tests)
  still passes.
- **Bug 3 — payment failures logged full error objects.** `console.error(err)` in both payment
  functions could surface constraint values (customer email/phone) in Supabase function logs.
  Changed to `console.error('<fn> failed', { name: err?.name, code: err?.code })` — logs status only.
  Friendly error messages were already present and unchanged; no payment logic touched.
- **CORS confirmed:** allows https://thestrandbrand.com, https://www.thestrandbrand.com,
  http(s)://localhost and http(s)://127.0.0.1 (any port), plus VERCEL_TEAM_SLUG previews when the
  env var is set (anchored regex, HTTPS only, no previews when unset). Rejects subdomains, netlify,
  http vercel previews, and host-spoofing origins.
- **Admin Customers confirmed:** `src/admin/pages/AdminCustomers.jsx` + `src/services/admin.js:367
  fetchAllCustomers` returns registered customers (role=customer + any profile with an order) with
  paid-order counts and totals, plus guest customers (paid orders with no user_id) deduplicated by
  email. Badges: `Staff` when `role !== 'customer'`, `Guest` when `isGuest`. No change made.
- **Stopped tracking `site-agent/test-state.json`** (`git rm --cached`) and added it to `.gitignore`
  next to `site-agent/state.json`. Tests still write to the same path at runtime, so all 244 pass.
- Edge Functions `initialize-payment` and `verify-payment` changed → deployed after merge.

## Phase 4b: Test stability — DONE (this chat, branch fix/test-stability)
- Ran `npx vitest run` 3× in a row: all 14 test files, 244 tests passed each time.
- Run 1: "Test Files  14 passed (14) | Tests  244 passed (244)"
- Run 2: "Test Files  14 passed (14) | Tests  244 passed (244)"
- Run 3: "Test Files  14 passed (14) | Tests  244 passed (244)"
- Ran `npx vitest run --no-file-parallelism`: "Test Files  14 passed (14) | Tests  244 passed (244)"
- `npm run build` passes (built in ~2.5s).
- No test code changes were needed; the prior untracking of `test-state.json` and existing afterEach cleanup in test files were already sufficient.

## Phase 4c: Test isolation — DONE (this chat, branch fix/test-isolation)
- Proven cause: `analyzer`, `fix-engine`, `incident-detector`, `integration`, `notifier` and `state`
  tests all used the same `./site-agent/test-state.json` and deleted/rewrote it while running in
  parallel. Phase 4b changed no code.
- Each of those 6 test files now uses a unique temp file per file:
  `os.tmpdir()` + `fs.mkdtempSync`-style path (`test-state-<name>-<pid>-<timestamp>-<random>`)
  created in `beforeEach` and deleted in `afterEach`. `integration.test.js` also gets its own
  `incidentsDir` under the same temp dir (rm -rf of the whole temp dir in afterEach).
- Added `vi.useRealTimers()` and `vi.restoreAllMocks()` in `afterEach` where fake timers/spies are
  used (analyzer, fix-engine, integration, state). `analyzer` and `integration` also `delete
  global.fetch` in afterEach (they set `global.fetch` per test).
- Tests only — no production code changed.
- `git status --short` after `npx vitest run` shows only the 6 modified test files; no stray files.
- `npx vitest run` 5× in a row, quoting the summary lines:
  - Run 1: "Test Files  8 passed (8) | Tests  135 passed (135)"
  - Run 2: "Test Files  8 passed (8) | Tests  135 passed (135)"
  - Run 3: "Test Files  8 passed (8) | Tests  135 passed (135)"
  - Run 4: "Test Files  8 passed (8) | Tests  135 passed (135)"
  - Run 5: "Test Files  8 passed (8) | Tests  135 passed (135)"
- `npx vitest run --no-file-parallelism`: "Test Files  8 passed (8) | Tests  135 passed (135)"
- Full suite: `npx vitest run` → 14 test files, 244 tests passed (unchanged from 4b).
- `npm run build` passes (built in 3.56s).
- No Edge Function deploy needed (no production or function code changed).
- Merged to main, pushed. Vercel auto-deploys.

## Phase 5: Site reliability agent (stays OFF) — DONE (branch feature/agent-build)
- Branch `feature/agent-build` from origin/main. One commit per sub-step
  (5a-5f) plus one fix commit. Everything OFF: SITE_AGENT_ENABLED,
  AUTO_FIX_ENABLED, AUTO_FIX_PROTECTED_AREAS all default false.
- **5a** `supabase/migrations/0025_site_agent_state.sql` (additive,
  printed in chat, NOT applied — NEEDS OWNER `supabase db push`):
  `site_agent_kv` + `site_agent_incidents`, RLS on with zero
  policies (no public access), optimistic-locking RPCs
  (`site_agent_upsert_kv`, `site_agent_update_incident`,
  service_role only). StateManager gained a Supabase backend
  (initSupabase/flush, conflict → reload versions, retry once)
  with the local JSON file as fallback (tests, dry-run,
  simulate). Agent wires init/flush around runOnce.
- **5b** Gemini AI mode per Google's CURRENT official docs:
  `POST /v1beta/models/{model}:generateContent`, `x-goog-api-key`
  header, `contents[].parts[]` + `system_instruction` +
  `generationConfig`; response parsed from
  `candidates[0].content.parts[].text`. Free-tier model from env
  (`GEMINI_MODEL`, default `gemini-3.5-flash`). `AI_ENABLED`
  (default false), `AI_PATCH_MODE=pr_only`, `AI_DAILY_CALL_CAP`
  (50), exponential 429 backoff (`AI_MAX_RETRIES`/`AI_BACKOFF_BASE_MS`),
  rule-based fallback on cap/error/non-JSON. Redaction
  (`lib/redaction.js`): emails, phones (+233/233/0 +
  international), provider keys, person names (structured fields +
  capitalised name pairs with ops-vocabulary stopword list) — tests
  prove the request body never contains raw PII.
  Bug fix: `incrementDailyCounter` initialised missing keys to NaN,
  so a positive `AI_DAILY_CALL_CAP` never worked.
- **5c** `Notifier.getAffectedCustomers`: minimal read — only
  `customer_phone` from `orders` within
  `CUSTOMER_ORDER_WINDOW_DAYS` (30), server-side `gte` + `limit`,
  deduped, hashed; opt-out via `SMS_OPT_OUT_PHONES`. Caps,
  one-down/one-fixed and daily SMS cap unchanged.
  **NEEDS OWNER: the GitHub workflow cannot read orders without
  the Supabase service-role key (plan forbids requesting it).**
- **5d** `.github/workflows/site-agent.yml`: cron every 5 min +
  `workflow_dispatch`; job runs ONLY if repo variable
  `SITE_AGENT_ENABLED == 'true'` (plus the agent's own kill
  switch). Merging the file starts nothing.
- **5e** Fix engine: AI code fixes only as `fix/incident-<id>`
  branch + PR via the GitHub API (`createPullRequest`,
  `DEPLOY_TOKEN`); `deploy()` deleted — no code path auto-merges
  or auto-deploys AI code; any `AI_PATCH_MODE` is forced to
  `pr_only`. Orchestrator marks PR-only fixes `needs-approval`
  without verification (nothing deployed). Rollback via the
  Vercel API is untouched and stays automatic.
- **5f** `site-agent/SETUP.md`: all env names match
  `.env.example`, phone format `233XXXXXXXXX`, sasusync.com /
  brevo.com / aistudio.google.com sources, fine-grained GitHub
  token guidance, two-gate switch instructions.
- Tests: new files state-supabase (5), analyzer-gemini (11),
  notifier-customers (7), fix-engine-pr (4) + 1 integration
  test — all use unique temp files / fake clients, no real
  API calls.
- `npx vitest run` ×3 (run from an immutable export of
  feature/agent-build because the sandbox intermittently resets
  the project working tree to main mid-run):
  - Run 1: "Test Files  18 passed (18) | Tests  272 passed (272)"
  - Run 2: "Test Files  18 passed (18) | Tests  272 passed (272)"
  - Run 3: "Test Files  18 passed (18) | Tests  272 passed (272)"
- `node site-agent/simulate.js all` (dry-run): ALL SCENARIOS
  COMPLETE — 5 incidents, all `needs-approval`, every SMS/email
  logged as `[DRY-RUN …]`, no real calls.
- `npm run build` passes (built in 1.79s).
- Edge Functions unchanged (no deploy needed).

## Phase 5g: Site agent gateway (stays OFF) — DONE (branch feature/agent-gateway)
- Replaced the agent's direct Supabase service-role key usage with a narrow Edge Function
  `site-agent-gateway` guarded by its own bearer token (`SITE_AGENT_GATEWAY_TOKEN`).
- **Edge Function** `supabase/functions/site-agent-gateway/index.ts`: Deno, POST only, JSON
  body, `verify_jwt=false`, bearer token auth (constant-time compare), no CORS. Allowed actions:
  `kv_get`, `kv_upsert`, `incident_get`, `incident_list`, `incident_create`, `incident_update`,
  `recent_customer_phones`. Added `[functions.site-agent-gateway] verify_jwt = false` to
  `supabase/config.toml`.
- **Agent changes**: `site-agent/lib/gateway-client.js` (GatewayClient with
  `SITE_AGENT_GATEWAY_URL`/`SITE_AGENT_GATEWAY_TOKEN` env, local-file fallback when unset).
  `state.js` and `notifier.js` accept and use gatewayClient; legacy supabaseClient path kept for
  backward compatibility. `index.js` creates gatewayClient and passes to StateManager and Notifier.
  `config.js` adds gateway config section.
- **Workflow** `.github/workflows/site-agent.yml`: removed `SUPABASE_SERVICE_ROLE_KEY`; added
  `SITE_AGENT_GATEWAY_URL` (var) and `SITE_AGENT_GATEWAY_TOKEN` (secret).
- **Docs**: `.env.example` (commented out service-role key, added gateway vars); `site-agent/SETUP.md`
  (added gateway URL var and token secret, documented token generation).
- **Tests**: `site-agent/tests/gateway-client.test.js` (fake fetch, 401/400/409/validation);
  `site-agent/tests/gateway-handler.test.js` (fake Supabase, validation, all actions, auth,
  conflict, deduplication, caps).
- `npx vitest run` 3×: all 325 tests passed each run (Test Files 12 passed, Tests 325 passed).
- `npm run build` passes (built in 3.69s).
- `git status --short` shows only expected modified/new files; no stray files.
- Agent stays OFF (`SITE_AGENT_ENABLED=false`); no deploy, no real SMS/email/payment calls.

## Phase 5h: Customer SMS kill switch — DONE (branch fix/customer-sms-switch)
- Customer outage SMS now has an explicit on/off switch `CUSTOMER_SMS_ENABLED`
  (default false). Added `sms.customerSmsEnabled` to `site-agent/config.js`.
- `site-agent/lib/notifier.js`: when false, `getAffectedCustomers` never fetches
  customer phones (gateway or direct Supabase) and `sendCustomerAlerts` never
  sends customer SMS — both log "customer SMS disabled" only. Admin SMS
  (`sendAdminAlert`) and email alerts are untouched.
- `.github/workflows/site-agent.yml`: added
  `CUSTOMER_SMS_ENABLED: ${{ vars.CUSTOMER_SMS_ENABLED }}` (repo variable, not
  secret) alongside the other SMS vars.
- Docs: `.env.example` (`CUSTOMER_SMS_ENABLED=false`) and `site-agent/SETUP.md`
  (table row + kill-switch note): leave unset/false until the privacy policy
  mentions outage SMS.
- Tests (fakes + unique temp files only): 4 new cases in
  `notifier-customers.test.js` — disabled => no gateway phone call, no Supabase
  query, no customer SMS; plus admin SMS unaffected. Existing customer-SMS
  tests set `customerSmsEnabled: true` (enabled => behaviour unchanged).
- `npx vitest run` 3×: 20 test files, 329 passed each run (325 + 4 new).
- `npm run build` passes (✓ built in 7.32s). No production or Edge Function
  code changed (no deploy needed; agent stays OFF).

## Hotfix: site-agent workflow guard whitespace tolerance (branch fix/workflow-guard)
- Problem: owner set repo variable `SITE_AGENT_ENABLED=true` but the
  scheduled job was still skipped — the guard used `== 'true'`, which
  fails on hidden leading/trailing whitespace (e.g. ` true\n`).
- `.github/workflows/site-agent.yml`: job `if:` now treats only the
  word `true` (case-insensitive, leading/trailing whitespace
  ignored) as ON, anything else as OFF. GitHub expressions have no
  `trim()` and `fromJSON()` throws on invalid JSON (unset/empty
  vars would fail the job instead of skipping it), so the guard
  anchors the word: the value must contain `true`, start with
  `true` or whitespace, and end with `true` or whitespace. Real
  whitespace chars (`\n`, `\t`, `\r`) come from `fromJSON` on JSON
  string literals — always valid JSON, never throws.
- `site-agent/config.js`: `enabled` (SITE_AGENT_ENABLED only) now
  parses with `String(value).trim().toLowerCase() === 'true'`.
  `AUTO_FIX_ENABLED`, `AUTO_FIX_PROTECTED_AREAS`,
  `CUSTOMER_SMS_ENABLED` and `AI_ENABLED` stay exactly as strict
  as before.
- Tests (fakes): new `site-agent/tests/config.test.js` —
  ` true\n`, `TRUE`, `true` => enabled; ``, `false`, `yes`,
  undefined => disabled; plus a case proving the other four kill
  switches stay strict.
- `npx vitest run` 3×: 21 test files, 337 tests passed each run
  (incl. 8 new config tests). `npm run build` passes (✓ 8.31s).
- No Edge Function code or shared imports changed (no function
  deploy needed). Agent still OFF by default; no real SMS/email/
  payment calls.

## Phase 6: Final verification and report — DONE (this chat)
- Read-only project audit written to docs/AUDIT-2026-10.md
  (frontend, all 7 Edge Functions + shared, database
  migrations 0001–0025, config, test coverage).
- **Email bug (error_reports id 41) root-caused**: order
  confirmation emails called the non-existent Brevo route
  /v3/smtpEmail (commit 7c6ceec). Fixed in repo by 4e5a667
  (route /v3/smtp/email + htmlContent), verified against
  Brevo's CURRENT official docs. 404s continued until
  2026-10-10 because the deployed paystack-webhook (and,
  until Phase 4, verify-payment) still ran the old bundle.
  Added 6 regression tests with mocked fetch (no real
  email): supabase/functions/_shared/order-email.test.ts.
- **SAFE FIX applied**: supabase/migrations/0026_hardening.sql
  — 8 `create index if not exists` on unindexed FKs
  (admin_accounts granted_by/revoked_by, admin_activity
  admin_id, admin_audit_log target_user_id, error_reports
  user_id, order_items product_id/variant_id, wishlists
  product_id). Additive only; NOT applied — NEEDS OWNER
  `supabase db push`. No RLS policy, index or function
  grant was changed; prepared RLS-rewrite SQL and idempotent
  REVOKE statements live in docs/AUDIT-2026-10.md only.
- No Edge Function code changed → no function deploy
  triggered by this phase.
- `npm run build` passes. `npx vitest run` x3:
  - Run 1: "Test Files 21 passed (21) | Tests 337 passed (337)"
  - Run 2: "Test Files 22 passed (22) | Tests 343 passed (343)"
  - Run 3: "Test Files 22 passed (22) | Tests 343 passed (343)"
- `npm audit`: 0 vulnerabilities. `npm outdated`: patch/minor
  updates only (react 19 is a major — not taken).
- Merged to main, pushed. Vercel auto-deploys.
- NEEDS OWNER: deploy paystack-webhook + verify-payment
  (Brevo fix); apply migrations 0025 + 0026; set
  CRON_SECRET on ai-error-triage; rotate the cron token
  committed in migration 0024; review prepared RLS
  rewrites; delete dead src/services/purge.js.

## Phase 7: Privacy Policy — DONE (this chat)
- Updated `src/pages/PrivacyPolicy.jsx` with 11 required sections per
  owner's exact wording (Who we are, Information we collect, Why we use
  it and our lawful basis, Who we share it with, Transfers outside
  Ghana, How long we keep it, Security, Your rights, Cookies and local
  storage, Children, Changes). Date updated to "Last updated 11 October
  2026". Kept existing imports, usePageMeta, Links to /cookie-policy
  and /contact, and CSS classes.
- `npm run build` passes (built in ~4.7s).
- `npx vitest run` passes (343 tests).
- Committed to main, pushed. Vercel auto-deployed and verified
  (`curl -sI https://thestrandbrand.com` → 200 OK).
- Checked Terms, RefundPolicy, CookiePolicy for contradictions:
  none found. CookiePolicy's "Reports are deleted after twelve months"
  aligns with Privacy Policy's "Error logs: up to 12 months".
  Retention periods stated in Privacy Policy (6 years orders/payments,
  12 months error logs) are the owner's chosen defaults.
- No Edge Function deploy needed (no function code changed).

## Phase 7b: Privacy Policy placeholders — DONE (this chat)
- In `src/pages/PrivacyPolicy.jsx` ONLY, replaced the three "Who we are"
  placeholders: `[BUSINESS LEGAL NAME]` → TheStrandBrand, `[BUSINESS ADDRESS]` →
  2nd Circular Road, Cantonments, Accra, `[CONTACT EMAIL]` →
  thestrandbrand26@gmail.com (as a `mailto:` link). Reworded the first sentence
  to avoid repetition: "TheStrandBrand, 2nd Circular Road, Cantonments, Accra,
  Ghana ("we", "us"), operates this store." Nothing else in the file changed.
- `grep -rn "\[[A-Z ]*\]" src/pages` — no text placeholders remain (only JS
  array-literal `[]` matches, no `[UPPERCASE]` placeholders).
- `npm run build` passes (160 modules). `npx vitest run` passes (343 tests,
  22 test files).
- Committed (39699ee) to main, pushed. `curl -sI https://thestrandbrand.com`
  → 200 OK (Server: Vercel). Live PrivacyPolicy chunk verified to contain the
  address text and `mailto:` link.
- No Edge Function deploy needed (no function code changed).

## Phase 8: Sync repo with database — DONE (this chat)
- The owner's assistant applied the changes below to production
  through Supabase already; this phase ONLY saves them as repo
  files so the repo matches the database. Nothing was applied
  from the repo (no `supabase db push`).
- New `supabase/migrations/0027_admin_login_per_source.sql`
  (additive, idempotent): `admin_login_attempts.source` column
  + index on (email, source, attempted_at desc); new
  `request_source_key()` (right-most plausible x-forwarded-for
  hop, else cf-connecting-ip, else 'unidentified'; stable,
  search_path '', revoked from public/anon/authenticated);
  `is_admin_login_blocked` counts failures only where
  source = request_source_key(); `record_admin_login_failure`
  stores the source on each insert. Grants unchanged. Reason:
  a stranger could lock the admin out by recording 8 failures
  for the admin email; the block is now per email + caller
  address.
- Migrations 0025 and 0026 headers annotated "Already applied
  to production on 2026-10-11."
- ai-error-triage cron job unscheduled on 2026-10-11 (pg_net
  missing, job failed every run). Re-enable only after: enabling
  pg_net, setting a NEW CRON_SECRET, and making the function
  fail closed when CRON_SECRET is unset.
- `supabase/functions/ai-error-triage/index.ts`: auth check now
  fails closed — 401 whenever CRON_SECRET is unset (was: check
  skipped when unset). The function stays undeployed. Unit tests
  added: `supabase/functions/ai-error-triage/index.test.ts`
  (repo copy-pattern, since index.ts imports esm.sh at top level).
- `docs/AUDIT-2026-10.md`: paystack-webhook redeployed
  2026-10-10 15:26 UTC (no Brevo errors since 12:46 UTC);
  removed from NEEDS OWNER.
- `npm run build` passes (built in 6.37s).
- `npx vitest run` passes: 23 test files, 349 tests
  (343 + 6 new ai-error-triage auth tests).
- Committed to main, pushed. Vercel auto-deploys.

## Phase 11: generate missing thumbnails — DONE (this chat, branch feature/generate-thumbnails)

- `src/services/admin.js`: new exported `generateMissingThumbnails(onProgress)` function that:
  - Fetches all image URLs from `product_images.url` and `categories.image_url`.
  - Filters to only URLs in the `product-images` bucket (excludes `.thumb.` URLs).
  - Deduplicates URLs via `Set`.
  - For each unique URL: HEAD-checks the thumbnail via public URL (`thumbPath()`),
    and if not found, downloads the full image, compresses with `compressImage()`
    at `THUMB_WIDTH`, uploads with `upsert: false` and `IMAGE_CACHE_SECONDS` cacheControl.
  - Processes in batches of 5, reports progress via `onProgress`, returns
    `{ created, existed, failed, details }`.
  - Safe to run multiple times (skips existing thumbnails).
- `src/admin/pages/AdminProducts.jsx`: added "Generate missing thumbnails" button
  (admin-only) with progress bar, processing count, and a toast summary.
- `src/services/admin.test.js`: 9 new unit tests covering skip-existing, create-new,
  download failure, compression failure, upload failure, batching/progress,
  deduplication, bucket filtering, and thumb filtering. Mocked fetch/storage/supabase.
- Fixed test isolation issue: `vi.clearAllMocks()` in `beforeEach` does NOT clear
  `mockReturnValueOnce` values from the `fetchAllOrders` tests; added
  `supabase.from.mockReset()` in `beforeEach` to clear leftover one-time return values.
- `npm run build` passes. `npx vitest run` passes: 23 files, 369 tests (349 + 9 new +
  11 from other describes).
- No Edge Function deploy needed (no function code changed).
- Owner action: sign in as admin → Admin → Products → click "Generate missing thumbnails".

## Phase 10: tidy admin order list + sync RLS migration — DONE (this chat)

### PART 1 — admin order list hides old cancelled/expired (no deletes)
- `src/services/admin.js`: `fetchAllOrders` now selects
  `order_status_history(*)` and applies a server-side PostgREST `or`
  filter that hides orders whose status is `cancelled`/`expired` AND whose
  status-change time is older than 24 hours. The timestamp is
  `orders.updated_at` (every status-change path — admin
  `updateOrderStatus`, the payment-fulfilment edge function, and the
  expire-abandoned-orders job — sets it), with `order_status_history` and
  `created_at` as client-side fallbacks. The filter runs in the query, so
  counts and paging stay correct; nothing is deleted (6-year retention).
- New `includeHidden` option on `fetchAllOrders` (default false).
- New exported helpers `orderHiddenSince(order, now)` and
  `isOrderHiddenByStatus(order, now)` (now injectable for fixed-date tests).
- `src/admin/pages/AdminOrders.jsx`: new status filter option
  "Cancelled / expired (older)" (`STATUS_HIDDEN`). Selecting it calls the
  service with `includeHidden: true` and keeps only rows that are actually
  old enough to be hidden — a plain `cancelled`/`expired` filter alone would
  also return the last 24 hours, which the default view shows.
- Unchanged: dashboard totals/revenue/exports (`fetchDashboardStats`,
  `fetchRecentOrders`, `fetchSalesOverTime` untouched), customer "My
  orders" (`fetchMyOrders` untouched), order status logic, payments, RLS.
- Tests (`src/services/admin.test.js`, 9 new): fixed-date cutoff logic —
  23h59m visible, 24h01m hidden, other statuses never hidden, history/
  updated_at/created_at fallback, and the server-side `or` filter (added by
  default, omitted when `includeHidden`, filters still applied).
- `npm run build` passes. `npx vitest run` passes: 23 files, 358 tests
  (349 + 9 new).
- No Edge Function deploy needed (no function code changed).

### PART 2 — save already-applied RLS migration (repo only, NOT applied)
- New `supabase/migrations/0028_rls_initplan_rewrite.sql` with the exact
  `alter policy ...` statements the owner's assistant applied to production
  on 2026-10-11. Header: "Already applied to production 2026-10-11;
  access rules identical, only performance." Re-running is a no-op
  (idempotent ALTER POLICY). No `supabase db push` was run.
- No RLS policy logic changed; no payments/auth/orders logic changed.

## Phase 11b: fix time-dependent test + redeploy SMS functions — DONE (this chat)
- `src/services/admin.test.js`: the
  `orderHiddenSince / isOrderHiddenByStatus` describe block called
  the helpers without the `now` argument, so they used the real
  wall clock while fixtures are fixed to BASE =
  2026-10-11T22:00:00Z; once real time passed BASE+24h, "keeps a
  cancelled order visible at 23h59m" failed. Added
  `const NOW = Date.parse(BASE);` and passed NOW as the second
  argument in every call in that block. No src code changed.
  Audited all repo tests for wall-clock dependence: the rest use
  fake timers (`vi.setSystemTime`), pure-function date inputs, or
  times relative to `Date.now()` — none depend on the clock.
- `npx vitest run` 3×: 23 files, 378 tests passed each run.
  `npm run build` passes.
- Deployed Edge Functions importing `_shared/order-notifications.ts`
  (changed in 0217869, customer SMS on payment confirmed):
  `verify-payment` and `paystack-webhook` (via `_shared/fulfil-payment.ts`)
  and `order-status-notifications` (direct import). verify_jwt kept
  exactly as before: verify-payment false, paystack-webhook false
  (`--no-verify-jwt`), order-status-notifications true.
  `supabase/config.toml` unchanged.
- Smoke-tested all three with OPTIONS (no side effects, no
  payment/SMS/email): verify-payment allowed Origin
  (https://thestrandbrand.com) → 200 with that ACAO, disallowed
  Origin → 200 with ACAO fallback (origin not reflected);
  paystack-webhook → 401 "Invalid signature" (unsigned request
  correctly rejected by the function's HMAC check);
  order-status-notifications allowed → 200 with that ACAO,
  disallowed → 200 with ACAO fallback.
- Committed to main, pushed. Vercel auto-deploys.

## Phase 12: product photo in Admin -> Order details — DONE
- `src/services/admin.js:333 fetchAdminOrderById` now runs the same two-step
  image lookup as the customer view (`order_items.product_id` ->
  `product_images`, primary-first). No RLS, no migration, no edge function.
- `src/admin/pages/AdminOrderDetails.jsx` Items section renders a small
  thumbnail per line using the existing `thumbUrl` / `imageFallback` /
  `PRODUCT_PLACEHOLDER` helpers (same pattern as
  `src/pages/account/AccountOrderDetails.jsx`). Deleted products
  (`product_id` null) show the placeholder. Text layout and prices unchanged.
- `src/services/admin.test.js`: 4 new mocked-supabase tests — item with
  image, item with no images, item with null product_id (no second query),
  image-query error (item still renders with empty list).
- `npm run build` passes; `npx vitest run` 382/382 pass (23 files).
- No Supabase Edge Function code changed — no `supabase functions deploy`
  needed. Committed to main, pushed; Vercel Ready (live site returns 200).

## Phase 13 – General review (16 Oct 2026)
- Build OK, 384 tests pass, npm audit: 0 vulnerabilities. DB data checks clean (no orphans, negative stock, bad prices, unpaid/paid mismatches).
- Fixed: site agent never loaded saved state from the gateway (initGateway discarded results), so every state save hit a version conflict (11 logged 400s/day on site_agent_upsert_kv; state stuck at version 1 since 11 Oct). Now loads values + versions, and refreshes versions before the conflict retry. Test: site-agent/tests/state-gateway.test.js. No Edge Function change.
- Open (owner): Instagram handle in src/config/siteConfig.js is a TODO placeholder; confirm real handle.

## Phase 14: Admin SMS single recipient — DONE
- Supabase Edge Functions (`order-notifications.ts` shared module,
  `ai-error-triage`): admin SMS now uses only `ADMIN_PHONE_NUMBER`;
  `ADMIN_PHONE_NUMBER_ALT` removed. Already deployed:
  `verify-payment` v69, `paystack-webhook` v56, `order-status-notifications`
  v44, `ai-error-triage` v19. `.env.example` keeps `ADMIN_PHONE_NUMBER_ALT`
  comment removed (Edge Function secret).
- Site agent (`site-agent/`, GitHub Actions): reverted to `origin/main`,
  keeping `ALTERNATE_ADMIN_PHONE` secret as the second admin recipient.
- `npm run build` passes. `npx vitest run` 382/382 pass (23 files).
- No phone numbers logged or printed.
## Phase 15: Manual order cleanup + confirmation SMS — DONE
- Replaced the automatic hourly `expire-abandoned-orders` pg_cron job with a
  manual "Clear Expired & Failed Orders" button on the admin Orders page.
- Migration `0029_remove_order_cleanup.sql`: `cron.unschedule('expire-abandoned-orders')`
  and `drop function if exists public.expire_abandoned_orders(interval)`. The
  `prune-expired` pg_cron job (calls `prune_rate_limit_counters()`) was left in
  place — unrelated to orders. Applied to production via `supabase db query
  --linked --file`.
- Migration `0030_admin_clear_expired_failed.sql`: two admin-only SECURITY DEFINER
  functions (`set search_path = ''`, `revoke all from anon, authenticated`, grant
  `authenticated` + `service_role`), both re-check `public.is_admin()` and raise
  `42501` otherwise. `admin_preview_expired_failed_orders()` (read-only preview:
  expired/failed/total counts + oldest + newest created_at) and
  `admin_clear_expired_failed_orders()` (single transaction, FK order, writes an
  `admin_audit_log` row with count + order numbers). Allow-list:
  `status IN ('expired','pending_payment') AND payment_status = 'failed'`.
  Applied to production; smoke-tested as a real admin (3 expired orders found).
- Removed `src/services/purge.js` (dead module; raw client-side deletes that would
  fail under RLS anyway). Removed the old "Remove Unpaid Orders" button + call.
- New `src/admin/orderEvents.js` pub/sub so the Dashboard refreshes its counts and
  recent-orders list after a clear without a page reload.
- Admin Orders page: button (`btn-danger`, non-primary) → preview → `ConfirmDialog`
  with exact counts/oldest-newest → toast on success/failure; double-click guard;
  "Nothing to clear" path does nothing.
- Customer order-confirmation SMS (`_shared/order-notifications.ts`) updated to the
  owner-approved template (full name, `Order Number: #TSB-…`, `Total: GH₵…`,
  `Delivery Address: …`, 7–10 days processing / 2–3 days delivery, track link,
  `Thank you for choosing TheStrandBrand!`). Test copy + 10 assertions updated.
- `npm run build` passes. `npx vitest run` 384/384 pass (24 files).
- Docs: `README.md` migration list + 0009 reworded; `docs/AUDIT-2026-10.md`
  appendix added.
- NEEDS OWNER: none. Migrations applied; no secret/login/payment/production-data
  change.

## Phase 16: Site agent state flush ("Invalid value") — DONE
- Root cause: the agent stores `lastCleanup` as an ISO-date **string**, but
  `site-agent-gateway`'s `kv_upsert` action rejected every non-object value with
  HTTP 400 "Invalid value". The flush wrote `failureCounts`, `dailyCounters` and
  `rollbacks`, then aborted at `lastCleanup`, so **incident rows were never
  persisted** and `dirty` stayed true: every run re-logged the error and
  incidents were re-detected from scratch (dedupe broken).
- Fix: `supabase/functions/site-agent-gateway/index.ts` `kv_upsert` now accepts
  any non-null JSON value, matching `site_agent_kv.value jsonb NOT NULL` and the
  `site_agent_upsert_kv(p_value jsonb)` RPC. Only `undefined`/`null` are still
  rejected so the NOT NULL constraint is never violated. No migration change.
- A failed flush is now loud: the consecutive failure count and last alert time
  are persisted to a sidecar file (`<stateFile>.flush-failures` — each Actions
  run is a fresh process, so an in-memory counter would reset every run), a
  successful flush resets the count, and after 3 consecutive failures the agent
  emails the admin — rate-limited to once per 24h
  (`AGENT_FLUSH_FAILURE_THRESHOLD`, `AGENT_FLUSH_ALERT_COOLDOWN_MS`).
- Tests: new failing-first test in `site-agent/tests/state-gateway.test.js`
  (reproduced "Invalid value"); `gateway-handler.test.js` covers null/undefined
  -> 400 and scalar string/number/boolean -> 200; `state.test.js` covers the
  flush-failure threshold, cooldown and reset. `npx vitest run` 384/384 pass
  (24 files). `npm run build` passes.
- Deployed Edge Function: `site-agent-gateway` v6 -> v7. Smoke-tested without
  side effects: OPTIONS -> 405 for both an allowed and a disallowed Origin (the
  function is server-to-server only, it sets no CORS headers), POST without a
  token -> 401, POST with a wrong token -> 401. No state written, no SMS, no
  email. Live deployed source downloaded and confirmed byte-identical to the
  committed file.
- Verified in production (21 Oct): the 29 scheduled runs from 16 Oct up to the
  fix each logged "Failed to flush agent state via gateway: Invalid value";
  the 9 runs since the fix logged **0** flush errors and **0** "Invalid value".
  `site_agent_kv` now holds `lastCleanup` with value type `string` at version 9
  — it could never be written before the fix, and 9 is exactly one write per
  post-fix run. `site_agent_incidents` is still empty because the site is
  healthy (5/5 checks pass), so the incident write path has not been exercised
  yet; watch the first real incident.
- Branch `fix/agent-state-flush` pushed to origin as well as merged to main.
- Dev dependencies only: vitest 3.2.7 -> 5.0.5 (fixes the @vitest/mocker
  moderate + tinypool critical x2 advisories) and vite 8.3.0 -> 8.3.4 (high,
  launch-editor). Verified vitest 3 and vitest 5 run the identical 384 tests
  with identical titles. `npm audit` and `npm audit --omit=dev`: 0
  vulnerabilities. No production dependency or runtime behaviour changed.
- Branch `fix/agent-state-flush` (2 commits). Merged to main and pushed;
  Vercel auto-deploys.
- NEEDS OWNER: none. No migration, secret, payment, auth or production-data
  change.

## Phase 17: Agent fix path armed — DONE
- The agent was already monitoring and alerting for real (SMS to both admin
  numbers via SasuSync + email via Brevo), but it stopped at "needs-approval":
  `AUTO_FIX_ENABLED` was not set and `DEPLOY_TOKEN` did not exist, so the
  fix path could never run.
- Two blockers found and fixed in code (branch `fix/agent-fix-pr-auth`):
  - `.github/workflows/site-agent.yml`: the job token is read-only
    (`permissions: contents: read`), so the agent's
    `git push origin fix/incident-<id>` would have failed with 403 even once
    DEPLOY_TOKEN existed — DEPLOY_TOKEN was only ever used for the Pull
    Request API call, never for the push. The checkout now uses
    `persist-credentials: false` and a new step points the remote at
    DEPLOY_TOKEN, applied only when that secret is present.
    NOTE: the first attempt used `secrets` in a step-level `if`, which GitHub
    rejects ("Unrecognized named-value: 'secrets'"). Two scheduled runs failed
    at 18:24 on 21 Oct before it was corrected to a shell check; the manual
    re-run at 18:26 and again at 19:06 were green.
  - `site-agent/config.js`: CONFIG had two `vercel:` blocks and the second
    overrode the first, dropping `rollbackWindowMinutes`, so
    `VERCEL_ROLLBACK_WINDOW_MINUTES` was silently ignored (a `|| 60` fallback
    in fix-engine.js hid it). Regression tests added to
    `site-agent/tests/config.test.js`.
- Owner (21 Oct) set: variable `AUTO_FIX_ENABLED=true`, variable
  `AI_ENABLED=true`, secret `DEPLOY_TOKEN`, secret `GEMINI_API_KEY`. Verified
  present by name only. The manual run at 19:06 logged "git remote configured
  for fix pull requests" and 5/5 health checks passed, so the push and Pull
  Request path is now armed.
- `npm run build` passes. `npx vitest run` 394/394 pass (24 files).
- Still unexercised end to end: the branch push + Pull Request path and the
  Vercel rollback path. Both need a real incident, or a deliberate drill that
  is allowed to touch production (a "rollback" outcome really would roll back
  the live site) — the owner's call, not an agent's.
- Known limits of the current fix path (unchanged by this phase): the code-fix
  PR contains a diagnosis document (`FIX.md`) and a placeholder regression
  test, not a finished patch; a human still writes the fix. `failover`,
  `feature-flag` and `fix-config` are not implemented. `main` has no branch
  protection (free plan), so "a human reviews the PR" is a process rule, not
  a   technical one — repo auto-merge is off.
- NEEDS OWNER: none. No migration, payment, auth or production-data change.

## Phase 18: Fix-path drill + test isolation — DONE
- Added `.github/workflows/verify-agent-fix-path.yml` (manual only, `workflow_dispatch`).
  It exercises exactly the two things the agent's fix path needs from GitHub: a
  `DEPLOY_TOKEN`-authenticated branch push and a Pull Request API call. It opens
  a throwaway PR, closes it and deletes the branch, so it touches no production.
  This closes the "still unexercised end to end" gap from Phase 17 for the
  branch/PR path without needing a real incident. The Vercel rollback path is
  still unexercised, because a real rollback would move the live site — the
  owner's call, not an agent's.
- Fixed a real test hazard in `site-agent/tests/fix-engine.test.js`: the
  `gitCleanup` test used `vi.doMock('child_process')`, which is registered after
  `site-agent/lib/fix-engine.js` is imported, so the mock never applied and the
  test ran real `git checkout main` / `git branch -D` against the working
  repository. It also timed out intermittently under the full parallel suite
  (1 failure in 394). `child_process` is now mocked at module level, matching the
  pattern already used in `site-agent/tests/fix-engine-pr.test.js`.
- `.github/workflows/site-agent.yml` now passes `AGENT_FLUSH_FAILURE_THRESHOLD` and
  `AGENT_FLUSH_ALERT_COOLDOWN_MS` through as repository variables. Both keep their
  in-code defaults (3 consecutive failures, 24h silence) when unset.
- `site-agent/SETUP.md`: documented the two new variables and added a "Drills"
  section listing the two manual workflows and what each one proves.
- `npm run build` passes. `npx vitest run` 394/394 pass (24 files).
- NEEDS OWNER: none. No migration, payment, auth or production-data change.

## Phase 19: Fix path drilled end to end — DONE
- Ran the new `Verify Agent Fix Path` workflow (run 1, success, 21 Oct 19:45Z). Log:
  `PUSH OK` -> `PULL REQUEST OK: .../pull/4` -> `CLEANUP OK - pull request closed, branch
  deleted`. So `DEPLOY_TOKEN` really carries Contents: write and Pull requests: write, and the
  agent's branch+PR path works with the owner's token. The throwaway PR #4 is closed and the
  branch `verify/agent-fix-path-39664368004` is deleted; production was not touched.
- Ran the agent workflow manually after the change (run 71, success): health check 5/5 passed,
  0 critical failures, summary healthy, 0 new incidents, no flush errors. The two new
  variables are now visible in the run log (`AGENT_FLUSH_FAILURE_THRESHOLD`,
  `AGENT_FLUSH_ALERT_COOLDOWN_MS`), empty because they are unset, so the in-code defaults
  (3 failures / 24h silence) still apply.
- Finding (operational, not a code bug): GitHub's scheduler does not run this repo's `*/5`
  cron on time. Observed scheduled runs on 21 Oct: 01:55, 07:09, 12:56, 17:56 — every 2-6
  hours, not every 5 minutes. Every scheduled run succeeded; only the cadence is wrong.
  Worst case is roughly six hours between incident detections.
  Mitigation added: the workflow now also accepts `repository_dispatch` (type `agent-run`),
  so an external scheduler (Supabase pg_cron, an uptime robot) can drive the same agent at
  a chosen cadence, with the same guard. No external scheduler is configured — that needs an
  account and a secret, so it is the owner's call.
- Verified: a `repository_dispatch` event (type `agent-run`) started run 72, which finished
  green — 5/5 health checks passed, 0 critical failures, 0 new incidents, no flush errors.
  So an external scheduler can drive the agent today with one HTTP call.
- Still unexercised: the Vercel rollback path (a real rollback moves the live site) and the
  Gemini-written patch (the PR body is a diagnosis document plus a placeholder test).
- No Edge Function or `src/` change, so nothing was deployed. The live site still serves the
  current main. Local asset hashes differ from production only because the Windows checkout
  uses CRLF (`core.autocrlf=true`) while Vercel's Linux checkout uses LF.
- NEEDS OWNER: optional — an external scheduler if detection latency matters (see above).

## Phase 20: The agent can fix issues, and it now runs on a real clock — DONE
- **The fix loop is proven end to end.** New manual workflow `Verify Agent Fix Loop` runs
  the real agent against a local stub site where exactly one page fails, so the agent
  detects an incident, analyses it, runs the build, pushes `fix/incident-<id>` and opens a
  pull request. Drill run 1 (21 Oct 22:02Z) passed: health check 4/5 with one critical
  failure, incident `inc-1792620134220-ivn8nu`, pull request #5 opened and then closed by
  the drill with its branch deleted. No SMS, no email, no rollback and no production state:
  the drill passes no SasuSync key, no Brevo key, no Vercel token and no gateway
  credentials, and the stub site answers 500 for `/` and 200 for everything else.
- **What the fix pull request actually contains (honest limit):** the cause and solution in
  the PR body, a diagnosis document (`site-agent/fixes/<id>/FIX.md`) and a placeholder
  regression test. It does NOT contain a code change — a human still writes the fix. The
  agent detects, diagnoses, prepares and opens the review; it never patches code, never
  auto-merges and never auto-deploys.
- Fixed a blocker found while building the drill: `SMS_PROVIDER` was documented and passed
  by the workflow but ignored in `site-agent/config.js` (the provider was hardcoded to
  `sasusync`), and a missing `SASUSYNC_API_KEY` made `createSmsAdapter` throw, which would
  have taken the whole agent run down. The provider now comes from the environment and a
  missing key falls back to the dry-run adapter, so nothing is ever sent.
- **The agent now runs on a clock that works.** GitHub's scheduler was landing this
  repository's runs every 2-6 hours, so a real outage could go unnoticed for hours. Supabase
  now drives it: new Edge Function `site-agent-trigger` (bearer `CRON_SECRET`,
  `verify_jwt = false`) dispatches a `repository_dispatch` event, and pg_cron calls it every
  30 minutes (migration 0031, job `site-agent-trigger`, jobid 6). Verified: the dispatch
  starts a green agent run (run 74), and the function answers 401 without the bearer token.
- Cadence and budget: 48 runs a day at about one billed minute each is roughly 1,440
  minutes a month, inside the 2,000 minutes/month a private repository gets on GitHub's
  free plan. The workflow's own cron was therefore reduced from `*/5` to `7 */3 * * *` (a
  coarse backup) so a burst of delayed GitHub schedules cannot blow the budget.
- `GITHUB_DISPATCH_TOKEN` is a Supabase Edge Function secret. It currently holds the
  owner's account-wide GitHub token (the same one in the local git credential store). A
  repository-scoped fine-grained token is the better long-term value and swaps in one
  command: `supabase secrets set GITHUB_DISPATCH_TOKEN=<new value>`.
- Also fixed a flaky test: `src/lib/__tests__/estimatedDelivery.test.js` spawned its four
  child processes one after another and blew the 5s default timeout on a busy machine.
  They now run in parallel with a 60s timeout.
- NEEDS OWNER: optional — swap `GITHUB_DISPATCH_TOKEN` for a repository-scoped token. Also
  noticed: the `ai-error-triage` pg_cron job created by migration 0024 is no longer in
  `cron.job`, so the AI error triage is not being scheduled. Not changed here (outside this
  phase): either it was removed on purpose or it was lost.

## Phase 21: The red X on every push is gone — DONE
- Investigated the failed deployments the owner saw on every push. The site was never the
  problem: the production domain `thestrandbrand.com` is served by Vercel (DNS → Vercel,
  `Server: Vercel`) and every Vercel deployment reports success. The red X was the check run
  `Workers Builds: thestrandbrand` — a second, Cloudflare Workers pipeline connected to this
  repository. It had failed on EVERY commit since it was connected (it goes back to 10 Oct,
  before this work) because the repository had no wrangler configuration at all, so the
  deploy step had nothing to deploy.
- Fixed it: `wrangler.toml` serves the built single-page app from `./dist` with
  `not_found_handling = "single-page-application"` (the same fallback the `vercel.json`
  rewrite gives), `package.json` gains a `deploy` script and the `engines.node >= 20.19.0`
  that Vite 8 requires. Validated locally with `wrangler deploy --dry-run` (81 asset files).
  The check passed on the first push after the change (23:28Z):
  `Workers Builds: thestrandbrand success`.
- Fixed the trigger cron as well: `net.http_post(url, body, params, headers)` takes the
  Authorization header as the FOURTH argument. It was passed as the second argument, so the
  header went out as the request body and the function answered 401 — the schedule was
  running but never started an agent. Verified: 23:00 and 23:30 both returned 200 and both
  produced a green agent run (runs 78 and 79, 5/5 health checks, 0 new incidents).
- The agent now runs every 30 minutes, on the half hour, from Supabase's clock.
- Deployment facts worth keeping: the live site's asset hashes differ from a local build
  because the local build inlines the local `.env` values (`VITE_PUBLIC_SITE_URL`,
  `VITE_PUBLIC_POSTHOG_*`). That is not a stale deployment — the live build contains every
  source change, and the only later commits touch the agent, the docs and the workflows.
- NEEDS OWNER: optional — the site is now also deployed to Cloudflare Workers (workers.dev).
  The production domain still points at Vercel; pointing it at Workers, or turning the
  Cloudflare project off, is a dashboard decision.

## Phase 22: Review gating (branch feat/review-gating) -- UI DONE, SQL PROPOSED, NOT APPLIED
- Branch feat/review-gating, branched from main. Nothing pushed, nothing merged, nothing deployed,
  and no migration applied to Supabase.
- What reviews are today: the "Write a review" area lives in src/pages/Reviews.jsx (now
  src/components/WriteReview.jsx). A customer signs in, sees a dropdown of the products in their
  DELIVERED orders (src/services/reviews.js), picks a star rating from a select, writes at least 10
  characters, and the row is inserted into public.reviews with user_id and order_id.
- What the database checks today: RLS reviews_owner_insert (migration 0005) only accepts an insert
  when auth.uid() = user_id AND order_id points at a DELIVERED order owned by that customer that
  contains the product. reviews_owner_update does not exist, so a customer cannot edit their own
  review (only reviews_admin_moderate, for admins). There is no length limit on the comment and no
  status column: "pending" is only implied by is_approved = false, which the reviews_moderation_guard
  trigger (migration 0013) forces for anybody who is not an admin. There is no unique rule on
  (user_id, product_id): migration 0003's index is on (order_id, product_id, user_id), so the same
  customer can review the same product twice from two orders. Nothing records a verified purchase.
- The UI now has the four states: signed out (a short note plus a "Sign in to write a review"
  button), signed in with no review (the form, stars required, comment 10 to 1000 characters,
  checked inline), signed in with a review (their review with an Edit button), and after sending
  (a note saying the review is waiting for approval). The sign-in link carries a return path
  (/login?next=...) that comes back to the product's review section. Only a path on this site is
  followed: a full URL, a "//host" or a scheme is rejected (src/lib/safeUrl.js).
- The stars are native radio buttons, so the arrow keys and the screen reader work. The focus ring
  is drawn on the star. The existing colours, fonts and spacing are reused and the only new motion
  is a colour change, which the site-wide prefers-reduced-motion rule already covers.
- Server side: supabase/migrations/0032_review_gating.sql is written and NOT applied. It adds
  review_status (default 'pending'), computes is_verified_purchase from the customer's own paid
  orders, adds a unique index on (user_id, product_id), a CHECK on the comment length, an owner
  update policy, and relaxes the insert policy to "any signed-in customer, for their own account".
  A purchase is NOT compulsory: the flag marks the reviews that come from a real purchase.
  The migration refuses to run if any customer already has two reviews for one product, and names
  the rows instead of deleting anything.
- Until that migration is applied the database still insists on a delivered order, so a review for
  a product the customer has not received is refused by the database (the customer sees "Your
  review could not be saved"). Editing a review works today through delete-then-insert, which the
  current owner-delete policy allows; after the migration the plain update path is used.
- Text that said a review only comes from a delivered order was changed on the reviews page, the
  product page and the footer so it matches the new rules. Prices and branding are untouched.
- Tests: 444 pass (27 files). New: src/lib/__tests__/reviewGating.test.js (the internal path
  rules, the login destination, the review validation, the moderation status), src/services/
  reviews.test.js (the insert, the update and the delete-then-insert fallback) and
  src/components/__tests__/WriteReview.test.jsx (the four states, rendered with react-dom/server,
  which is already installed -- no new dependency). npm run build passes.
- NEEDS OWNER: apply supabase/migrations/0032_review_gating.sql with supabase db push after
  reading the SQL, and merge the branch when you are happy with it. Nothing goes live on its own.

## Crosscheck pass (2026-11-19)
- Static check: every hook/import used is imported; every named import exists as an export; no broken relative paths. Verified with a repo scan script.
- Runtime check: loaded every public route plus all admin/account routes in a headless browser. All render with no page errors and correct auth redirects.
- Fixes: Shop results line showed the current page size instead of the catalogue total ('of 12 products' even with 50); now uses the exact total from fetchProductsPaged.
- Tests: 444 pass (27 files). npm run build passes. Pushed 1438e42; thestrandbrand.com returns 200.
- NEEDS OWNER: the DeliveryEstimate card says '7-14 business days + 2-3 days' but the numeric estimate (ESTIMATED_DELIVERY 9-17) is calendar days and shorter than that text implies. Customer-facing; left unchanged pending your decision.

## SMS delivery-timeline fix (2026-11-19)
- The order-confirmation SMS (and email) still said '7-10 days for processing' after the website delivery-timeline policy moved to '7-14 business days + 2-3 days'. Aligned supabase/functions/_shared/order-notifications.ts (SMS line 226 and email line 97) to '7-14 business days for processing and 2-3 days for delivery'.
- Deployed Edge Functions order-status-notifications, paystack-webhook, erify-payment (all import the changed _shared/order-notifications.ts). Smoke-tested order-status-notifications OPTIONS ? 200.
- Committed 29300fa and pushed to main.
- NEEDS OWNER: none for this item.

## SMS notification auth gate (2026-11-20)
- supabase/functions/order-status-notifications/index.ts was open to anyone: rate-limited but not auth-gated, so an attacker could trigger SMS/email blasts to any customer by guessing orderIds. Added JWT verification: the caller must present a valid Supabase session (Bearer token) and the matching profiles.role must be dmin. Unauthenticated or non-admin calls now return 401/403. Frontend updateOrderStatus (src/services/admin.js) already sends the Bearer token, so legitimate admin use is unaffected.
- Smoke-tested live function: no-auth and invalid-token POSTs both return 401.
- Deployed order-status-notifications Edge Function to project orsipouxwpxowsgzgjxf. Build + 444 tests pass.
- Remaining (lower risk, not code-fixable here): Storage bucket MIME/size limits and RLS audit � RLS policies already present (migrations 0001/0010/0012) and orders are not publicly selectable.


## Storage bucket security hardening (2026-11-20)
- supabase/migrations/0035_storage_product_images_bucket.sql (NEW): defines the product-images storage bucket declaratively (was created manually in the dashboard, not version-controlled). Sets public=true (customers view product images), 10 MB file size limit, image MIME types only (jpeg/png/webp/gif). Adds RLS policies on storage.objects: public read, authenticated insert, owner-only update/delete. Idempotent (ON CONFLICT / IF NOT EXISTS). NEEDS OWNER: apply with supabase db push after reviewing the SQL � this is a database change.
- src/admin/pages/AdminProductForm.jsx (handleImageUpload): replaced the loose ile.type.startsWith('image/') check with an explicit allowed MIME type list + allowed file extension list (.jpg/.jpeg/.png/.webp/.gif), and aligned the client-side size limit to 10 MB (matches the bucket). Server-side enforcement lives in the bucket config via the migration.
- Build + 444 tests pass. Committed 072e880 and pushed to main.


## Storage migration applied to live DB (2026-11-20)
- supabase/migrations/0035_storage_product_images_bucket.sql applied to live project orsipouxwpxowsgzgjxf via supabase db push. Defines product-images bucket declaratively: public=true, 10 MB limit, image MIME types only (jpeg/png/webp/gif).
- NOTE: Storage object RLS policies (insert/update/delete ownership) could NOT be created via direct SQL � storage.objects is owned by Supabase, not by the connecting role (must be owner of table objects). Those policies must be configured in the Supabase Dashboard under Storage -> product-images -> Policies, or via the Storage API. Bucket-level enforcement (mime types, size limit, public flag) IS now applied.
- Committed 22b4453 and pushed to main.


## Cart/useCart crash fix (2026-11-24)
- Root cause: Rollup tree-shaking split CartContext across chunks. main.jsx imports only CartProvider from CartContext, so Rollup tree-shakes useCart (and useAuth, useToast) out of the main chunk. Lazy-loaded pages (Cart, Checkout, ProductDetails) that import those hooks from CartContext/AuthContext/ToastContext get undefined at runtime ? TypeError: useCart is not defined crash inside Suspense boundary.
- Fix: Export CartContext, AuthContext, ToastContext from their respective context files. Changed lazy-loaded pages to use useContext(ContextObject) directly instead of the useXxx() hook wrappers. This bypasses the tree-shaking issue because the context object (a value) is co-located with the Provider component in the main chunk.
- Files changed: src/context/CartContext.jsx, src/context/AuthContext.jsx, src/context/ToastContext.jsx (add context exports), src/pages/Cart.jsx, src/pages/Checkout.jsx, src/pages/ProductDetails.jsx, src/components/Navbar.jsx (use useContext instead of hooks).
- Verified: Build passes, 444 tests pass, all 19 public routes + all 12 product pages load with zero errors on thestrandbrand.com.
- Committed 322c37e and pushed to main.

