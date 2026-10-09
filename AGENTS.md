# Rules for any AI agent working in this repo (TheStrandBrand)

Store: wig e-commerce for customers in Ghana. Stack: Vite/React, Supabase (Postgres + Edge Functions),
Vercel (auto-deploys on push to main), Paystack (LIVE mode), SasuSync (SMS), Brevo (email), PostHog.
The owner is not a developer. Be careful, boring and reversible.

## NEVER (no exceptions)
1. Never read, print, log, edit, or commit `.env` or any secret value (keys, tokens, phone numbers).
   If `.env` needs a change, tell the owner the exact line. Never write to `.env` yourself.
2. Never send real SMS or emails to customers. Tests use fakes/mocks. Never make real payment calls.
3. Never force-push, rewrite history, or delete branches/tags. Never push straight to main without
   passing build + tests (see Deploy rules).
4. Never run destructive database commands: no DROP, DELETE, TRUNCATE, `db reset`, or ALTERs that drop
   or rename things. Migrations must be additive only (`create table if not exists`, RLS enabled).
5. Never change payments, authentication, orders logic, or existing RLS policies unless a phase in
   docs/MASTER-PLAN.md explicitly lists it.
6. Never turn the site agent on. `SITE_AGENT_ENABLED`, `AUTO_FIX_ENABLED`, `AUTO_FIX_PROTECTED_AREAS`
   stay `false` everywhere. Never create or change GitHub secrets/variables or Vercel env vars.
7. Never add a dependency without stating why in the report. Never refactor, reformat, or rename
   unrelated code. Never change prices, branding, or customer-facing text unless a phase says so.
8. Never merge the old branch `feature/delivery-estimate` (wrong rules: business days). 
9. Never guess an API. Look up the provider's current official docs, or stop and ask.

## WORKING STYLE (the tool crashes on long output)
- Short replies. Each file write under ~100 lines; for longer files write a skeleton, then add sections.
- If a write fails once, change approach (edit tool or smaller chunks). Never retry identical input.
- One phase per chat. Start every phase with: `git status`, `git branch --show-current`, `git log --oneline -8`.
- Commit small and often. Update docs/PROGRESS.md at the end of each phase (no secrets in it).

## DEPLOY RULES
- Merge to main only when the phase is finished, `npm run build` passes, and all tests pass.
- Vercel deploys on push to main. After pushing, confirm the deployment is Ready (check the Vercel
  dashboard output/CLI if available, and `curl -sI https://thestrandbrand.com`).
- Deploy Supabase Edge Functions only if their code (or a shared file they import) changed, by name:
  `supabase functions deploy <name>`. To find which functions import a shared file:
  `grep -rl "<shared-file-name>" supabase/functions`.
- After deploying, smoke-test without side effects (for example an OPTIONS request with an allowed
  and a disallowed Origin). If anything breaks: `git revert` the commit (no force), push, redeploy the
  previous functions, and report.

## STOP AND REPORT "NEEDS OWNER" when
you need a secret or login, a production data change, a change to payments/auth/orders/RLS,
anything outside the plan, or a test you cannot make pass after 2 attempts. Do not improvise.

## REPORT FORMAT
Max 10 lines: what was done, tests, what was deployed, anything NEEDS OWNER, next phase.
