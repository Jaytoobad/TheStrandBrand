# TheStrandBrand launch checklist

Everything that still needs a real value, a decision or a dashboard step.
Tick items off as you go. **Never paste secret keys into chat or commit them to git.**

Last reviewed: 4 October 2026

---

## 1. Business details (edit in `src/config/siteConfig.js`)

| Done | Item | Current value | Where it shows |
|---|---|---|---|
| [x] | Real business email | `abigaillartey99@icloud.com` | Contact page, Admin → Settings |
| [ ] | Real Instagram link | `https://instagram.com/thestrandbrand` (placeholder) | Footer, Contact page |
| [ ] | Confirm TikTok link | `https://tiktok.com/@the.strandbrand` | Footer |
| [ ] | Confirm Snapchat link | `https://snapchat.com/add/the.strandbrand` | Footer |
| [x] | Confirm WhatsApp number | `054 198 8028` (`233541988028`) | Floating button, order help, email templates |
| [x] | Confirm call number | `054 302 2208` | Contact page |
| [x] | Business location or address | "Accra, Ghana" confirmed on 1 October 2026 | Footer, email templates |

> If you change the WhatsApp number, also update it in both files in `supabase/templates/` and paste them into Supabase again.

## 2. Photos and branding

| Done | Item | File to replace (keep the same name, or update `siteConfig.js`) |
|---|---|---|
| [ ] | Hero slide 1 photo | `public/assets/hero-placeholder-1.png` |
| [ ] | Hero slide 2 photo | `public/assets/hero-placeholder-2.png` |
| [x] | "The Collection" photo on the home page | Done: `src/assets/collection-hair.jpg` (bundles + 3 wigs) |
| [ ] | Product photos | Upload in **Admin → Products** (fallback: `public/assets/placeholder-product.jpg`) |
| [ ] | Category photos | Upload in **Admin → Categories** (fallback: `public/assets/placeholder-category.jpg`) |
| [x] | Link-preview image for WhatsApp/Instagram shares | Done: `public/assets/og-image.jpg` (1200×630, slogan in white on the hero photo). Regenerate with `node scripts/make-og-image.mjs` — the client's "Paty" script face is a paid font, so the preview currently uses the free OFL Great Vibes substitute |
| [x] | Unused founder photo | Removed unused `public/assets/placeholder-ceo.jpg` placeholder |
| [x] | Old collection photo | `src/assets/background.jpg.jpg` was already absent and is no longer referenced |

## 3. Delivery and pricing

Fees are edited in **Admin → Settings → Delivery fees** (no code change needed). The server charges whatever is saved there.

| Done | Item | Notes |
|---|---|---|
| [x] | Greater Accra fee | **GH₵35** (confirmed) |
| [x] | Decide fees for the other 15 regions | Owner approved the listed GH₵45–60 fees on 1 October 2026 |
| [x] | Apply and verify fees for the other 15 regions | All 16 live `delivery_rates` rows read back with the approved values on 1 October 2026 |
| [x] | Delivery times | Owner confirmed 7 days to prepare plus 2–3 days to deliver on 1 October 2026 |

## 4. Legal pages

| Done | Item | Notes |
|---|---|---|
| [ ] | Lawyer review | Refund, Privacy, Cookie and Terms pages should be checked by Ghana-qualified counsel, including US-region PostHog analytics and cross-border data processing |
| [ ] | Registered business name and number | Not shown anywhere yet. Add them to Terms and Privacy once registered |
| [ ] | Refund policy version | Checkout records version `2026-09-28` (`supabase/functions/initialize-payment/index.ts`). If you change the refund policy, update this date and the "Last updated" line, then redeploy the function |

## 5. Emails

| Done | Item | Notes |
|---|---|---|
| [x] | Supabase custom SMTP configuration | Brevo SMTP is enabled at `smtp-relay.brevo.com:587` |
| [ ] | Verify email sender and delivery | Verify the configured sender address in Brevo, then send a safe auth-email test |
| [x] | Branded email templates | Confirm sign up and Reset password templates saved in Supabase on 1 October 2026; required URL variables retained |
| [ ] | Order confirmation emails (Resend) | Needs Edge Function secrets `RESEND_API_KEY` and `ORDER_NOTIFICATION_FROM_EMAIL`. Re-confirmed absent from `supabase secrets list` on 2 October 2026, so no order emails are sent (the code skips them safely). Resend needs a verified domain, which `thestrandbrand.com` can provide |
| [ ] | Order SMS (Arkesel) | Swapped in for Twilio on 5 October 2026 — Arkesel is a Ghanaian gateway, so an account and a local sender ID are obtainable without Twilio's foreign-account and per-country sender registration. Needs `ARKESEL_API_KEY` and `ARKESEL_SENDER_ID`, and a sender ID approved from inside the Arkesel account first. **Two constraints to decide on:** the sender name is capped at **11 characters**, so `TheStrandBrand` (14) cannot be used — `TheStrand` or `StrandBrand` would have to be chosen; and approval is an operator-level step that takes a few business days, so it is worth requesting today rather than after everything else is ready |
| [ ] | **Consequence of the two rows above: nobody is told when an order arrives.** With neither channel configured, a paid order sits in Admin → Orders until somebody opens the dashboard and looks. The customer sees "Order Confirmed" and can track it, so nothing looks broken — which is exactly why this can go unnoticed while real orders go unfulfilled for days. For a shop taking live money this is the most important line in this table. Cheapest fix is the SMS one (Arkesel needs no domain); the email channel additionally needs a domain you own, which also removes the `vercel.app` address from every customer email |
| [ ] | **Both channels notify the customer, not the shop.** Found while wiring Arkesel: `sendOrderNotifications` mails `order.customer_email` and texts `order.customer_phone`, so even once both are configured the *owner* is still not told that a paid order has landed — the order still waits in Admin → Orders to be looked at. The row above is therefore only half-fixed by configuring either provider. The other half needs the shop's own number as a destination: either a second recipient on the SMS (cheap, one credit more, and the cheapest thing that solves it) or an owner notification email. The shop numbers are in `src/config/siteConfig.js` and would need to reach the Edge Function as a secret, since they are not in the function's environment today |

## 6. Current site URL and custom domain

Current canonical URL: `https://the-strand-brand.vercel.app` until a custom domain is purchased.

- [x] Local `.env` and `.env.example` use the current Vercel URL
- [x] Vercel `VITE_PUBLIC_SITE_URL` is set to `https://the-strand-brand.vercel.app` for Production; live contact page verified after deployment
- [x] Supabase Auth Site URL corrected 2 October 2026. It was pointing at `https://the-strand-brand-code-com1.vercel.app/` — a **preview deployment**, not the shop. That value is the fallback redirect Supabase uses when a requested `redirect_to` is not allowlisted, so any auth email that fell through landed on a preview URL. Now `https://the-strand-brand.vercel.app/`
- [x] Supabase Edge Function secret `PUBLIC_SITE_URL` set to the current Vercel URL on 1 October 2026

### `thestrandbrand.com` — LIVE 4 October 2026

The domain was bought on Cloudflare (`craig`/`margaret` nameservers). DNS was
configured on 4 October 2026 and is live:

- `thestrandbrand.com` → A `64.29.17.65` / `216.198.79.65`
- `www.thestrandbrand.com` → CNAME `f6d4853f9f565f5b.vercel-dns-017.com`

Both set to **DNS only** (grey cloud), which is deliberate: with Cloudflare's
orange-cloud proxy on, Cloudflare terminates TLS in front of Vercel and
interferes with Vercel issuing its certificate.

SSL is issued and `https://www.thestrandbrand.com` serves the shop, verified
against the production bundle. `http://` → `https://` redirects correctly.

Done in this pass:

- [x] Domain added in Vercel and both records published in Cloudflare
- [x] SSL issued; the shop loads over HTTPS on the new domain
- [x] `https://thestrandbrand.com` and `https://www.thestrandbrand.com/**` added to the Supabase redirect allowlist. Additive — every previous entry, including the production `/reset-password` and the preview patterns, was preserved
- [x] Supabase Auth **Site URL** → `https://thestrandbrand.com` (it had been pointing at `https://the-strand-brand-code-com1.vercel.app/`, a preview deployment)
- [x] Edge Function secret `PUBLIC_SITE_URL=https://thestrandbrand.com`
- [x] `VITE_PUBLIC_SITE_URL` and `PUBLIC_SITE_URL` updated in `.env.example`, `.env` and `README.md`

Still to do:

- [x] **The apex is the primary domain.** Both `https://thestrandbrand.com` and `https://www.thestrandbrand.com` now return 200 directly, with no redirect between them. The TLS certificate is `CN=thestrandbrand.com` (Let's Encrypt, valid to 2 January 2027), and Supabase accepted the apex as a password-reset `redirect_to` with a 200 rather than rejecting it as not allowlisted
- [x] **Vercel Production env var `VITE_PUBLIC_SITE_URL` set and redeployed.** Verified against the live output rather than assumed: all 48 `sitemap.xml` URLs and the `robots.txt` `Sitemap:` line are on `https://thestrandbrand.com`, the canonical and `og:url` tags resolve there, and all 64 shipped JS files were scanned with no occurrence of the old `vercel.app` domain anywhere
- [ ] Brevo: add and verify the domain (DNS records), then change the sender to `hello@thestrandbrand.com`
- [ ] Resend: verify the domain, then set `ORDER_NOTIFICATION_FROM_EMAIL` (this also gives order emails a matching sender instead of a `vercel.app` address)
- [x] Sitemap submitted to Google Search Console 4 October 2026. It was submitted *before* the final rebuild, so that first fetch returned `vercel.app` URLs. Harmless, for three reasons: a sitemap is a discovery hint and does not force indexing; Google re-fetches sitemaps periodically, so the next fetch gets the corrected list; and every page on the old domain now returns `200` with `<link rel="canonical" href="https://thestrandbrand.com/...">`, so any old URL that gets indexed consolidates onto the new domain by canonical rather than competing with it. Re-submitting is free and only speeds it up
- [ ] **Do NOT rename the Vercel project yet.** Earlier advice here suggested renaming it to `thestrandbrand` for cosmetic hyphen reasons. That is now a bad idea and should be ignored. `the-strand-brand.vercel.app` currently serves `200` with a canonical tag pointing at `thestrandbrand.com`, which is exactly the signal Google wants when moving a domain: old URLs consolidate onto the new one instead of dying. Renaming the project would take the old address offline, turning any indexed `vercel.app` URL into a `404` and throwing that consolidation away. Revisit only once the new domain is indexed in Search Console, and even then it buys nothing but tidier text
- [x] **Only a push to `main` reaches `thestrandbrand.com`.** Verified 4 October 2026 from the GitHub API: the repository's default branch is `main`, which is what Vercel treats as the production branch, and the apex serves whatever the latest production build contains. Pushing any other branch (this worktree is on `rotating-spike`) creates a *preview* deployment on a `*.vercel.app` address and changes nothing customer-facing. From this worktree that means `git push origin HEAD:main`, not a bare `git push`. If the Vercel project's Production Branch has been changed by hand, the live site will not move on a `main` push — it is the one setting that cannot be read from the repo, and it is under **Settings → Git → Production Branch**

## 7. Payments (before accepting real money)

- [ ] Paystack account fully verified (business documents submitted)
- [ ] Paystack → Settings → API Keys & Webhooks → Webhook URL set to
      `https://orsipouxwpxowsgzgjxf.supabase.co/functions/v1/paystack-webhook`. The function is deployed and **does** reject unsigned calls (verified 2 October 2026: an unsigned POST returns `401 Invalid signature`), but that only proves the server half is live — it says nothing about whether Paystack is configured to *call* it. Only the dashboard can confirm that
- [ ] Complete one full test payment, confirm "Order Confirmed" then Track Order
- [x] Live mode is active: a successful production payment was recorded on 30 September 2026. **Correction (2 October 2026):** this was previously evidenced by "the Vercel public key is `pk_live`", which proves nothing — `VITE_PAYSTACK_PUBLIC_KEY` is not read anywhere in `src/`, and no `pk_` key appears in any built bundle. Checkout is a pure server-side redirect: `initialize-payment` calls Paystack with the secret key and returns an `authorizationUrl` the browser navigates to (safer, and why the key is unnecessary). **Live vs test is decided solely by the `PAYSTACK_SECRET_KEY` secret in Supabase Edge Functions**, so confirm it starts `sk_live_` and treat the Vercel variable as dead config to delete
- [ ] Place one small real order and refund it from Paystack to confirm the full flow
- [ ] Confirm compliant fee-recovery pricing: Paystack's Merchant Agreement says card rules prohibit card acceptance surcharges. Do not add a payment-specific fee to delivery without written Paystack and Ghana legal advice; consider uniform advertised product pricing instead

## 8. Accounts, analytics and SEO

- [x] First admin account exists (one admin profile verified on 1 October 2026)
- [x] Vercel PostHog token and host are configured for Production. The project uses the US host and analytics are consent-gated; include cross-border processing in counsel's review
- [x] Supabase Edge Function PostHog settings configured with the existing US project on 1 October 2026
- [x] `sitemap.xml` and `robots.txt`: built automatically on every deploy (`seo.config.js`), including every active product. New products appear after the next deploy
- [x] Google Search Console: site added and `https://thestrandbrand.com/sitemap.xml` submitted on 4 October 2026 (48 URLs, all on the new domain). Section 6 records why that first fetch returned `vercel.app` URLs and why it was harmless. The one outstanding item is re-submitting after the structured-data deploy
- [ ] Google Business Profile (optional)

### Structured data — added 4 October 2026

What was actually wrong, verified against the live HTML rather than assumed: the
site shipped **no schema.org markup at all**, and `<link rel="canonical">` and
`og:url` were hardcoded to the home page in `index.html` and never updated. So
every product page told Google it was a duplicate of the home page, and a link
shared on WhatsApp previewed the logo card no matter which wig it pointed at.

Shipped:

- [x] **Site-wide graph in the served HTML** (`index.html`): `Organization`,
      `LocalBusiness` + `HealthAndBeautyBusiness`, and `WebSite`, with
      `areaServed` covering all 16 regions and **deliberately no postal address**
      (there is no public location; inventing one puts a false map pin in a
      machine-readable format). The business email, phone and `sameAs` social
      links are build-time placeholders filled from `src/config/siteConfig.js`
      (`seo.config.js`), so the footer and the markup can no longer disagree, and
      the build fails if a placeholder name is ever misspelled
- [x] **Per-page identity** (`usePageMeta`): every page now sets its own
      canonical, `og:url`, `og:title`, `og:description` and preview image instead
      of inheriting the home page's. Only `?page=` survives into the canonical — a
      filter, sort or search term is a view of `/shop`, not a document of its own.
      Product pages are addressed by their *current* slug, so a link using a name
      the product used to have consolidates onto the real URL instead of being
      indexed as a second copy
- [x] **Product markup** (`Product` + `BreadcrumbList`, via `useJsonLd` and
      `src/lib/structuredData.js`): price, currency, availability, item condition,
      seller, brand, category, SKU, main photo, and — only when approved reviews
      exist — `aggregateRating` and the `Review` entries the page is already
      showing. Merchant-entered text is stripped of markup and escaped so a name
      containing `</script>` cannot break out of the tag
- [x] **Dead pages are no longer indexable.** A URL that does not exist answers
      `200` with the app shell, so the 404 page now sends `noindex, follow`
- [x] Verified in a real browser against the live database, not just in the build:
      a product page emits both blocks, `canonical` and `og:url` are the product
      URL, the preview image is the product's own photo (with the logo's
      1200×630 dimensions removed rather than left to misdescribe it),
      `/shop?page=2` self-canonicalises, and a dead URL is `noindex`. The `Offer`
      price and `PreOrder`/`InStock` availability match what the page shows

Open because of this work:

- [x] **Sitemap re-submitted after the structured-data deploy** (5 October 2026,
      reported Success). One part of this item remains:
- [ ] **Run a product URL through Google's Rich Results Test.** Product markup is
      injected by React, so it only exists on the rendered page — testing the build
      output or `view-source` will show the static block alone and look like the
      change did not ship
- [ ] **Structured data is not a Merchant Center feed.** Free listings need a
      verified domain plus a feed, and Google wants `shippingDetails` and
      `hasMerchantReturnPolicy` before it will show price and shipping in results.
      Those were left out here on purpose: they must state the real per-region
      delivery fee and the real return window, and a wrong one is a Merchant Center
      disapproval. The delivery fees in Admin → Settings and the refund policy
      version are the source for them
- [ ] **Confirm the social links before relying on `sameAs`.** The markup now
      claims the Instagram, TikTok and Snapchat profiles the footer links to, and
      the Instagram one is still the placeholder handle from section 1. Entity
      data built on an unverified profile is worse than none
- [ ] **Give products SKUs.** 0 of the 51 active products have one, so no `sku`
      reaches the markup. SKUs are what a Merchant Center feed matches on, so
      without them the catalogue cannot be submitted properly
- [ ] **`PreOrder` availability with no release date.** 43 of 51 active products
      are `allow_preorder` with stock 0, so they are published as `PreOrder`.
      Google asks for an availability date on preorder and backorder offers. This
      is the same data-quality question as the made-to-order review in section 9,
      seen from search: confirm 43 of 51 really is made-to-order, and not the
      result of stock never being entered
- [ ] **Category pages cannot be crawled.** They live at
      `/shop?category=<slug>` behind `<button>` elements, so there is no `<a href>`
      for a crawler to follow and none of them are in the sitemap. The new
      `BreadcrumbList` advertises those addresses, which will not help while they
      are unreachable. Either render the category filter as links, or give
      categories real paths and add them to `seo.config.js`
- [ ] **The price-range branch of the markup is unreachable.** A sold-by-length
      product emits an `AggregateOffer` (low/high/offerCount) instead of a single
      `price`, but `Wig Bundles` — the only category with `sold_by_inches` — holds
      **0 products**, so nothing publishes a range. Same root cause as the
      unused length-level stock in section 9

## 9. Security follow-up

- [x] Baseline Vercel security headers configured in `vercel.json`
- [x] Paystack webhook verifies HMAC signatures; transient processing failures now return non-2xx so Paystack retries
- [ ] Enable leaked-password protection (Supabase advisor reports it disabled; the feature requires Pro) — dashboard step, no code change
- [x] Rate limiting added to guest checkout initialization, payment verification and public order tracking (`supabase/functions/_shared/rate-limit.ts`, migration `0008_rate_limiting.sql`). Limits: checkout 40/IP + 10/email per hour, verification 60/IP + 20/reference per hour, tracking 15/IP per 10 minutes. Migration applied and both functions deployed on 2 October 2026; blocking, counters and the friendly error message verified live
- [x] Reviewed the `is_admin` and `track_order` `SECURITY DEFINER` RPCs. Both pin `search_path = ''` and were revoked from `public` (migration `0006`); `track_order` is now revoked from `anon`/`authenticated` so the only public entry point is the rate-limited `track_order_limited`
- [x] Order ownership is decided server-side. `initialize-payment` used to trust a `userId` sent by the browser; it now verifies the Supabase access token and takes the account from the token, so an order can never be attached to another customer's account
- [x] Abandoned checkouts expire automatically. Migration `0009_expire_abandoned_orders.sql` adds an `expired` order status and a `pg_cron` job that expires unpaid `pending_payment` orders older than 3 days (14 were cleared on 2 October 2026). A second daily job prunes stale rate-limit counters
- [x] Full Content-Security-Policy in `vercel.json` (`default-src 'self'`, no inline scripts, images/connections limited to Supabase and PostHog). **If anything looks broken after deploys, this header is the first thing to relax**
- [x] Paystack `authorization_url` is validated server-side to `https://*.paystack.com` before the browser is redirected, and admin-entered courier tracking URLs are only rendered when they are plain http(s) links (`src/lib/safeUrl.js`)
- [x] Reviews page at `/reviews` with rating summary, product links and a write-a-review form; footer review strip on every page; "Review this product" link on product pages. Reviews stay restricted to delivered orders and need admin approval
- [ ] Reviews unlock once real orders are marked delivered — the store has 0 reviews today, so the page shows its invitation state. Never seed placeholder reviews; fake reviews break consumer-protection rules
- [x] **Critical privilege escalation found and fixed (2 October 2026):** `profiles_update_own` let any signed-in customer write `role = 'admin'` to their own row from the browser console, because RLS row policies do not restrict which columns are written. Confirmed live — the escalated account could then read orders and `is_admin()` returned true. Fixed by `0010_admin_role_protection.sql` (policy forces the stored role to be unchanged, plus a trigger rejecting role writes outside the grant/revoke functions)
- [x] Admin access is now an explicit list (`admin_accounts`) read by `is_admin()`, not a hand-edited column. Migration `0011_admin_access_control.sql`
- [x] Granting and revoking go through logged functions (`grant_admin_access` / `revoke_admin_access`). Revoking keeps the row with `revoked_at` set, so history survives and **no customer, order or product data is ever deleted**
- [x] `admin_audit_log` records every admin grant, revoke and sign-in. An admin can revoke their own access, which is how the last admin hands over cleanly
- [x] Failed admin sign-ins are counted per email address and blocked for 15 minutes after 8 failures, because Supabase's own limit is per IP and Ghanaian mobile customers share IPs
- [x] **Migration `0018` applied 2 October 2026.** `0008` derived the rate-limit bucket from the *first* `x-forwarded-for` entry, which the caller chooses (proxies append, so the real address is last). Every per-IP limit was rotatable by rotating that header — including `admin_login_record`, the only thing bounding the `anon`-callable `record_admin_login_failure`, so an attacker could have locked the sole admin out permanently. `0018` trusts the right-most parseable hop and adds a second per-target-email ceiling. Verified applied: the function body no longer uses `split_part` and the reverse loop is present
- [x] Payment reference is stored before the customer is redirected to Paystack (`initialize-payment`). It was written fire-and-forget, and `postgrest-js` resolves with `{ error }` instead of throwing — so a lost `payments` row left a *paid* order permanently unfulfillable, Paystack was told "ok" so it stopped retrying, and the 3-day cron job then wrote the order off as never paid. The order is now rolled back if the reference cannot be stored
- [x] A failed `order_items` insert no longer leaves a payable order with nothing in it. Order lines are checked and the order is rolled back, because a "fulfilled" order with zero lines sends the merchant an empty packing list while charging the customer
- [x] Duplicate cart lines can no longer beat the stock ceiling. Quantities are totalled per product/variant before the check, so `4 + 4` is rejected against a stock of `5` instead of being charged for 8 units
- [x] A failed `decrement_stock` is no longer discarded. `supabase.rpc()` resolves with `{ error }`, so the `try/catch` around it could never fire and a would-be oversell was silent; failures now log and leave a note on the order for the merchant
- [x] A late payment can no longer resurrect a deliberately cancelled or refunded order. The paid-order update excludes `cancelled`/`refunded` (but still allows `expired`, because taking the money beats stranding it), and a closed order that receives money gets an on-order note to reconcile against
- [x] **Edge Functions redeployed 2 October 2026** — `initialize-payment`, `verify-payment` and `report-error`, after migrations `0018`/`0019` as `0018` requires
- [x] A pending Mobile Money authorization is no longer reported to the customer as a failed payment. Paystack's `ongoing` status returned a 400, which rendered "We couldn't confirm this payment" over body text saying the opposite; `verify-payment` now answers 202 and the confirmation page polls
- [x] Re-verified after the fix with a throwaway customer account: self-promotion, calling the grant function, and reading the access list or audit log are all refused. The test accounts were deleted and all real data confirmed intact (4 accounts, 29 orders, 40 products)
- [ ] **Before the owner gets admin access:** enable 2FA on her Supabase account, hand over with `grant_admin_access(...)` (never a manual role edit), and walk her through `/admin/login`. When you no longer need access, revoke your own — do not delete rows
- [x] Supabase access token rotated and working — the new `sbp_fc…` token in `.env.local` authenticates against the management API and the project is linked, so `supabase db push` works again. **Rotate it once more when the work is done: it was pasted into a chat message, so treat it as exposed**
- [x] **Migration `0019` APPLIED 2 October 2026 — this is the most important line in this file.** It had never been applied, which was verified against live data rather than taken on trust: `allow_preorder` was still `true` on products holding real stock, so the published stock numbers were fiction — `initialize-payment` skipped the ceiling and `fulfil-payment` skipped the decrement, because `allow_preorder` switches off both halves of the stock system. The code fix had shipped; the migration that makes it bite had not. All 8 stock-tracking products now read `allow_preorder = false` and the column default is `false`, so new products are stock-tracked too. **The numbers the shop advertises are now the numbers it enforces**
- [ ] **Review the products that are genuinely made-to-order** (stock 0, not sold by length — the `raise notice` at the end of `0019` lists them). They are orderable at any time and advertise no stock. That is legitimate for made-to-order wigs, but it is most of the catalogue, so confirm that it is the intent and not leftover default. **Re-counted against live data on 4 October 2026: 51 active products, of which 43 have `allow_preorder` with stock 0. Only 5 products have any stock at all, and 0 have a SKU.** That is up from 29 of 37 when this was first written, so the catalogue has grown *and* the made-to-order share with it — either the new products were born made-to-order (migration `0019` set the column default to `false`, so new products should not be) or stock is going unentered as lines are added
- [ ] **The sold-by-length system is switched on but unused.** One category, `Wig Bundles`, has `sold_by_inches = true`, but it holds **0 products**. No other category sells by length. So the length-level stock system that `0014`/`0015` built is currently unreachable by any customer. If lengths are meant to be sold individually, either add products to that category or flag the categories it was meant for; if lengths are only descriptive, turn the flag off
- [x] **The hidden-category problem is fixed 2 October 2026.** `Pixie Curls SDD • 100% Human Hair • 10”` and `Blonde Bob with Dark Roots` both sat in `Luxe Pixie/Burmese Curls`, which was switched off, so no category page listed them and their category name rendered blank. That category is now active, and a query confirms every active product now sits in an active category
- [ ] **Seven categories have zero products** and will show an empty page if a customer clicks them: `Luxury Deepwave`, `Vietnamese Bonestraight Virgin Hair`, `Human Hair Short Bounce`, `Vietnamese BS Bob Wigs`, `Chic Pixie Cut Hair`, `Futura Bob Wigs` and `Wig Bundles`. Re-counted against live data on 4 October 2026 — `Futura Bob Wigs` is empty too, which is why this was six and is now seven. The filter sidebar lists every active category, so all seven are reachable and empty. Either add products, deactivate them, or hide empty ones from the filter
- [x] **`report-error` deployed 2 October 2026 — and it needed `--no-verify-jwt`.** Deployed the default way it returned `401 UNAUTHORIZED_NO_AUTH_HEADER`, because `src/lib/errorReporter.js` reports through `navigator.sendBeacon`, which cannot set an `Authorization` header. So every *anonymous* storefront error was rejected by the gateway — precisely the blindness the function exists to remove, since not being signed in is the normal case. Redeployed with `--no-verify-jwt` and verified: a header-less POST returns `200`, an empty message is still refused with `400`, and the rate limits (120/hour per hashed address, 30/hour per fingerprint) hold. Use `supabase functions deploy report-error --no-verify-jwt`
- [x] **Renaming a product no longer breaks its URL.** `AdminProductForm` sends `slug: slugify(form.name)` on *every* save, so editing a name silently repointed `/product/<slug>` and any link already shared on WhatsApp or bookmarked became a dead link, with nothing recording the old value. Migration `0020` adds `slug_redirects`, written only by a `SECURITY DEFINER` trigger; the storefront follows it, chains up to 5 hops and refuses to loop. Verified with real renames including the two-hop and cycle cases
- [x] **Product and category names cleaned 2 October 2026.** Removed hyphens and dashes, normalised the ragged `|` separators, collapsed double spaces and stripped stray leading/trailing whitespace across 6 categories and 26 products: `Body Wave-Futura Fibre Wigs` is now `Body Wave Futura Fibre Wigs`, and `Black and Brown Bodywave| 30” | 5x5 Closure` is now `Black and Brown Bodywave | 30” | 5x5 Closure`. **No slug changed** — they were already fully normalised, so this carried no URL risk at all
- [x] **Product pagination.** Added 2 October 2026: shop listings page at 12 per page with prev/next, numbered pages, ellipsis collapse, URL-persisted `?page=` and a "Showing 13–24 of 37" readout, for every category and for search/sort results
- [ ] **Before scaling to hundreds of products, move pagination into the query.** It is currently client-side over the existing single fetch, which is deliberate: the price sorts re-sort by `displayPrice()` in JS because the customer-facing price is not the `price` column (sale price, and the cheapest length on a sold-by-length product). PostgREST cannot order by that expression, so paginating server-side would silently mis-order results unless a view or RPC exposes a computed sort price first. The catalogue is 51 products (re-counted 4 October 2026), so the current approach is the right trade — the migration to revisit is the one to write if that changes
- [x] Cart stock ceilings now respect made-to-order. `fetchCartPrices` never selected `allow_preorder`, so every cart line was capped against a stock number that does not apply to a made-to-order product
- [x] Every product page renders again. `ProductDetails.jsx` had a `useEffect` below its early `return`s, so the hook count changed between the loading render and the loaded render and React rejected it — every product page hit the "Something went wrong" boundary, permanently, with no Add to Cart and no checkout. Build and bundle sizes confirm the fix is in the deployed output
- [x] Editing a product can no longer wipe its images and lengths. A failed load left a *blank but editable* form that looked like a real product with no photos and no lengths; saving it deleted every `product_images` and `product_variants` row (orphaning the stored files and nulling variant ids on past orders). The form is now locked until the product has actually loaded, and also if the category list fails to load — that one would otherwise have saved `category_id: null` and dropped the product out of every category page
- [x] **Editing a product works again (5 October 2026).** Every click on Edit showed the lock message above, which was working correctly — but `fetchProductForEdit` ordered its query by `sort_order`, and `sort_order` belongs to `product_variants`, not `products`. PostgREST answered `400 column products.sort_order does not exist` on every request, so no product could be opened for editing at all. Reproduced with the same query and the same `.single()` header the browser sends: 400 before, 200 after, returning the images, variants and category the form needs; the variants are now sorted in the response instead. The lock screen also prints the reason the database gave, because a bare "we could not load this" sent the owner looking for a network fault that was never the cause. **Every other `.order()` call in the codebase was checked against the schema and this was the only one naming a column its table does not have.** Still unconfirmed by the owner opening a product, since that check needs an admin session
- [x] Cart quantities are held to real stock. The cart re-read prices and stock but never compared them to the quantity, so a length with 2 left could sit in the cart at 6 and the customer only found out after completing the whole checkout form
- [x] Failed admin and account reads no longer render as empty data. `fetchDashboardStats` and `fetchInventory` discarded their query errors entirely (so the dashboard showed GH₵0.00 and Inventory showed "No product variants yet" as if the request had succeeded), and Customers/Addresses/Orders had no error state at all — a failed load told the owner the shop had no customers, or the customer they had no saved addresses

## 10. Marketing

- [ ] Short promo video ("brag" skill). Needs FFmpeg installed on this PC; not made yet
