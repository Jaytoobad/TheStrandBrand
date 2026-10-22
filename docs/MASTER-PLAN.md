# Master plan (run ONE phase per chat, in order). Rules are in AGENTS.md.

Known state (verify, do not assume): GitHub main may be behind the owner's local main. Work that may
exist only on the owner's computer: feature/sms-adapter, feature/email-alerts, feature/agent-hardening,
fix/order-sms-templates, feature/agent-free-ai, feature/guest-customers (some may already be merged).

## Phase 0: Safety and inventory
1. `git fetch origin`. Compare local main with origin/main; list local branches with unpushed commits
   (names + short hashes).
2. Create and push a backup tag from origin/main: `backup-2026-10-09`.
3. Push every local feature/* and fix/* branch with unpushed commits: `git push -u origin <branch>`.
   Do NOT push local main. Tell the owner if local main has commits origin/main lacks.
4. Create docs/PROGRESS.md listing each branch, what it contains, and merged yes/no. Commit.
Stop.

## Phase 1: Site agent code (safe: does not affect the website build)
1. Create branch integration/agent from origin/main. Merge feature/sms-adapter, feature/email-alerts,
   feature/agent-hardening (in that order; resolve conflicts keeping newest logic).
2. Fix the failing test "throws if incident outside rollback window" in site-agent/tests/fix-engine.test.js:
   use one top-level mockFetch reset in beforeEach, queue exactly the responses the code path consumes.
   Prefer checking the rollback window before any network call. Do not weaken production code.
3. Find why one site-agent integration test is flaky (timers/shared state) and stabilize it.
4. Verify rollback uses Vercel's CURRENT docs: promote POST /v10/projects/{id}/promote/{deploymentId},
   rollback POST /v1/projects/{id}/rollback/{deploymentId}, teamId query param. No real calls.
5. All tests + build pass. Merge to main, push. Stop.

## Phase 2: Order SMS templates (customer-facing; Edge Functions)
1. Review branch fix/order-sms-templates (supabase/functions/_shared/order-notifications.ts).
2. Confirm: customer "packaged" SMS is sent only when status changes to 'packaged', exactly once per
   order, via the admin status-update path (trace the code from admin update to the function call);
   admin new-order SMS uses the owner's exact format; no TSB- prefix doubling; links use https.
3. Tests with fake data only. Merge to main. Deploy every Edge Function that imports
   order-notifications.ts (see AGENTS.md). Smoke-test without sending any SMS. Stop.

## Phase 3: Estimated delivery on the website
Edit src/components/DeliveryEstimate.jsx (shared by Cart, Checkout, OrderConfirmation, ProductDetails,
TrackOrder).
1. Keep the existing message text EXACTLY. Directly underneath add:
   "Estimated Delivery: [Start Date] – [End Date]" ("Estimated Delivery:" in bold).
2. Start = order date + 9 calendar days; End = order date + 13 calendar days (7+2 and 10+3).
   Format "18 Oct 2026". Africa/Accra (UTC) date arithmetic; month/year rollover must work.
3. Optional prop orderDate. OrderConfirmation and TrackOrder pass the order's created_at; other pages
   use today. Invalid/missing date: show only the original message. Keep TrackOrder's admin-set
   "Current delivery estimate" line unchanged.
4. Put 9 and 13 in one config object in src/lib/estimatedDelivery.js. Tests: today=2026-10-09 gives
   18 Oct 2026 – 22 Oct 2026; month rollover; year rollover; invalid date.
5. Build + tests pass. Merge to main (Vercel deploys). Stop.

## Phase 4: Bug sweep (only bugs you can prove)
1. Run build, lint, all tests. Fix failures that are real bugs. Report anything else, do not "improve".
2. Checkout: confirm every request to initialize-payment / verify-payment shows a friendly error
   message on failure and logs status (no secrets/customer data). Confirm Edge Function CORS allows
   thestrandbrand.com, www.thestrandbrand.com, localhost only (plus VERCEL_TEAM_SLUG previews if set).
3. Admin Customers: registered customers, staff with orders (Staff badge) and guests (Guest badge) show.
4. Merge fixes to main, deploy changed Edge Functions only. Stop.

## Phase 5: Site reliability agent (stays OFF; build in sub-steps, commit each)
Branch feature/agent-build. Everything off by default.
5a State: move failure counts, incidents, SMS-sent flags, cooldowns, AI counters from the local JSON file
    to a Supabase table via a NEW additive migration (RLS on, no public access, optimistic locking).
    Apply it only if it is purely additive and you printed the SQL first; otherwise NEEDS OWNER.
5b AI: AI_PROVIDER=gemini using Google's CURRENT docs and a free-tier model (name from env), AI_ENABLED,
    AI_PATCH_MODE default pr_only, daily call cap, 429 backoff, fallback to rule-based mode, and
    redaction of names/emails/phones/keys before anything goes to the AI (tests prove it).
5c Customers SMS: complete Notifier.getAffectedCustomers with a minimal read (phone numbers of orders
    from the last 30 days) using the narrowest access possible. Do NOT use or request the service-role
    key in GitHub; if it cannot be done safely, NEEDS OWNER. Keep caps, one-down/one-fixed rule, opt-out.
5d Schedule: .github/workflows/site-agent.yml (every 5 minutes + manual run) that runs ONLY if the
    repository variable SITE_AGENT_ENABLED equals 'true', so merging it does not start anything.
5e Fix engine: AI code fixes go to a fix/incident-<id> branch + pull request only. Never auto-merge,
    never auto-deploy AI code, never touch protected areas. Rollback via Vercel API stays automatic.
5f SETUP.md rewrite: correct names from .env.example (SASUSYNC_*, BREVO_AGENT_API_KEY, EMAIL_FROM,
    ADMIN_EMAILS, ADMIN_PHONE, ALTERNATE_ADMIN_PHONE, VERCEL_*), phone format 233XXXXXXXXX, sasusync.com,
    fine-grained GitHub token, and how to switch it on by setting the repo variable.
Run simulate in dry-run mode. Tests + build pass. Merge to main (workflow stays inert). Stop.

## Phase 6: Final verification and report
List what is live, what is merged, what is deployed. Then a numbered list of what ONLY the owner can do
(rotate any key that appeared in screenshots: Brevo, SasuSync, Vercel; add GitHub secrets; Paystack
webhook; test one checkout on a phone; confirm Paystack mode; enable the agent gradually).

## Phase 7: Review gating (branch feat/review-gating)
This phase lists the review rules and the one RLS change, because AGENTS.md rule 5 says an existing
RLS policy may only change when a phase here says so. It covers:
- The "Write a review" area on /reviews (src/components/WriteReview.jsx): signed out, signed in and
  not yet reviewed, signed in and already reviewed, and the confirmation after a review is sent.
- Reviews may be written by any signed-in customer for their own account. Buying the product is NOT
  compulsory; the "verified purchase" mark is computed by the database from the customer's own paid
  orders and only labels the review.
- One review per customer per product (unique index). The customer is asked to edit their review.
- Every new review waits for an admin (review_status defaults to 'pending'); only an admin can
  approve or publish it.
- A comment of 10 to 1000 characters, and a rating of 1 to 5.
- The sign-in link from the review area returns to the product's review section. Only a path on this
  site may be followed: no full URL, no "//host", no scheme.
- Customer-facing text that says a review only comes from a delivered order is changed to match the
  new rules. Prices, branding and everything else stay as they are.
- Migration 0032_review_gating.sql is additive only, and the owner applies it with `supabase db push`
  after reading the SQL. Nothing is deployed from this phase without the owner saying so.

