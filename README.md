# TheStrandBrand

A full-stack e-commerce wig store for the Ghanaian market — React + Vite frontend,
Supabase (Auth, Postgres, Storage, Edge Functions) backend, and Paystack payments.

This is a **real, functioning application architecture**, not a static mockup:
products come from a real database, checkout is priced and verified server-side,
and admin access is controlled by a database role rather than a hardcoded password.

---

## 1. Project Overview

Customers can browse wigs, filter/search, select variants (length, color, etc.),
add to cart, check out as a guest or a registered user, pay with Paystack
(card / Mobile Money), track their order, leave verified reviews, and manage
addresses/wishlist/profile. Admins get a separate dashboard to manage products,
categories, inventory, orders, customers, reviews, and view analytics.

## 2. Features

- Customer storefront: home, shop with filters/sort, product details with
  variants and image gallery, cart, checkout, order confirmation, order
  tracking (authenticated + guest-by-order-number), account area, wishlist,
  reviews
- Admin dashboard: products (with image upload + variants), categories,
  inventory, orders (status + courier tracking), customers, review moderation,
  analytics, settings
- Secure Paystack integration via Supabase Edge Functions — the frontend never
  decides prices or payment status
- Row Level Security on every sensitive table
- Responsive, accessible, mobile-first design

## 3. Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, React Router |
| Backend | Supabase (Postgres, Auth, Storage, Edge Functions) |
| Payments | Paystack |
| Hosting | Vercel-compatible (or any static host + Supabase) |

## 4. Folder Structure

```
the-strand-brand/
├── src/
│   ├── components/    # Navbar, Footer, ProductCard, HeroSlider, route guards…
│   ├── pages/          # Customer-facing pages + pages/account/
│   ├── admin/           # Admin dashboard (AdminLayout + admin/pages/)
│   ├── context/         # AuthContext, CartContext, ToastContext
│   ├── services/        # All Supabase queries, grouped by domain
│   ├── config/           # siteConfig.js — the one file for business info
│   ├── lib/                # supabaseClient.js
│   └── styles/             # globals.css, variables.css (design tokens)
├── supabase/
│   ├── migrations/0001_init.sql   # Full schema + RLS policies
│   └── functions/
│       ├── initialize-payment/    # Re-prices order, starts Paystack transaction
│       ├── verify-payment/        # Verifies + fulfils after redirect
│       └── paystack-webhook/      # Verifies + fulfils via webhook (reliable path)
├── .env.example
└── README.md (this file)
```

### What each major folder does
- **components/** — reusable UI pieces used across pages (nav, cards, guards).
- **pages/** — one file per customer-facing route.
- **admin/** — the entire admin dashboard, kept separate from the storefront.
- **context/** — React Context providers for auth state, the cart, and toast
  notifications, available anywhere via `useAuth()`, `useCart()`, `useToast()`.
- **services/** — every database/Edge Function call lives here, organized by
  domain (products, orders, auth, wishlist, reviews, addresses, admin). Pages
  import from here rather than calling Supabase directly.
- **config/siteConfig.js** — the single file to edit for WhatsApp number,
  socials, hero banners and currency. Delivery fees are per region and are
  edited in **Admin → Settings** (table `delivery_rates`, migration 0007).
- **supabase/** — everything that runs on the server: the database schema and
  the three payment Edge Functions.

## 5. Local Installation

```bash
git clone <your-repo-url>
cd the-strand-brand
npm install
cp .env.example .env
# fill in .env — see Section 6 and 8 below
npm run dev
```

The app runs at `http://localhost:5173`.

## 6. Environment Variables

Copy `.env.example` to `.env` and fill in:

```
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-anon-public-key
VITE_PAYSTACK_PUBLIC_KEY=pk_test_xxxx
VITE_PUBLIC_SITE_URL=https://thestrandbrand.com
```

These three are safe to expose in the frontend build — they're public
identifiers, not secrets. Your Paystack **secret key** and your Supabase
**service role key** are configured separately as Edge Function secrets (never
in this file, never in frontend code — see Section 12).

## 7. What Supabase Does (in plain terms)

Supabase is a hosted Postgres database plus a set of ready-made backend
services built around it:
- **Auth** handles sign-up/login/password reset/email verification for you.
- **Postgres + Row Level Security (RLS)** is the actual database. RLS is a set
  of rules attached to each table that the database itself enforces — e.g.
  "a customer can only see rows in `orders` where `user_id` matches their own
  login." This means even if someone tampered with the frontend, the database
  would still refuse to hand over someone else's data.
- **Storage** holds uploaded files (product images) and gives back public URLs.
- **Edge Functions** are small server-side scripts (see Section 11) — this is
  where the Paystack secret key lives and where trustworthy work like "what is
  the real price of this order" happens, safely out of reach of the browser.

## 8. Supabase Setup

1. Go to [supabase.com](https://supabase.com) → New Project. Choose a region
   close to Ghana (e.g. an EU region) for lower latency.
2. Once created, go to **Project Settings → API**. Copy the **Project URL**
   and the **anon / public key** into your `.env` as `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Apply all files in `supabase/migrations/` in numeric order. They create the
   initial schema and the preorder, review, and policy-acceptance updates.
   With the [Supabase CLI](https://supabase.com/docs/guides/cli), run
   `supabase link --project-ref your-project-ref` then `supabase db push`.

## 9. Storage Setup (product images)

1. In the Supabase dashboard, go to **Storage → New Bucket**.
2. Create a bucket named exactly `product-images`. Make it **Public**.
3. (Optional but recommended) Under the bucket's policies, restrict `INSERT`
   to authenticated admin users only — the app already restricts who can
   *reach* the upload screen via RLS/role checks, but a storage-level policy
   is good defense in depth. A simple starting policy:
   ```sql
   create policy "admin_upload_product_images"
   on storage.objects for insert
   with check (bucket_id = 'product-images' and public.is_admin());
   ```
4. No other setup is needed — `uploadProductImage()` in
   `src/services/admin.js` uploads here and stores the resulting public URL
   in `product_images.url`.

New uploads also create a 640px thumbnail for storefront cards and category
tiles. To create thumbnails for existing bucket images, with `VITE_SUPABASE_URL`
in `.env`, run from PowerShell at the project root:

```powershell
$env:SUPABASE_SERVICE_ROLE_KEY = '<your-service-role-key>'
node scripts/make-thumbnails.mjs
Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY
```

The script reads the service-role key from the environment only; never commit
or share it.

## 10. Authentication Setup

Supabase Auth is enabled by default. Two things worth checking:
- **Project Settings → Auth → Email** — confirm "Confirm email" is switched
  on so new customers must verify their email before logging in (this is
  what powers the "check your email" screen after registration).
- **Project Settings → Auth → URL Configuration** — set your **Site URL**
   to the canonical customer-facing domain, not a Vercel preview URL. Add
   `https://your-domain.example/reset-password` to **Redirect URLs**. Set
   `VITE_PUBLIC_SITE_URL` to the same canonical origin in Vercel and in local
   `.env`. If it is missing, the app warns in production and falls back to the
   current browser origin, so configure it to ensure reset links use the
   canonical domain.

## 11. Edge Functions

There are three:

| Function | Purpose |
|---|---|
| `initialize-payment` | Re-prices the cart from the database (never trusts the browser), creates the order as `pending_payment`, and asks Paystack to start a transaction. |
| `verify-payment` | Called by the frontend right after Paystack redirects back. Verifies the transaction directly with Paystack, then marks the order paid and safely decrements stock. Idempotent — safe to call twice. |
| `paystack-webhook` | Called directly by Paystack's servers (not the browser) when a payment's status changes. This is the *reliable* path, since a customer can close their browser before the redirect fires. Verifies Paystack's HMAC signature before trusting anything. |

After a payment is first confirmed, shared fulfilment sends an order confirmation
email through Resend and optionally an SMS through Sasusync. Supabase Auth emails
(signup confirmation and password reset) use the separate Brevo SMTP configuration
in the Supabase dashboard; that does not route order emails. Sasusync is optional
and order SMS is skipped unless its secrets are configured. The handlers are
idempotent so the webhook and redirect verification do not send duplicate confirmations.

Deploy with the [Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
supabase login
supabase link --project-ref your-project-ref

supabase functions deploy initialize-payment
supabase functions deploy verify-payment
supabase functions deploy paystack-webhook --no-verify-jwt
```

(`--no-verify-jwt` on the webhook because Paystack calls it anonymously — the
function verifies authenticity itself via the signature check instead.)

## 12. Edge Function Secrets

These are **server-side only** — never put them in `.env` or any frontend file:

```bash
supabase secrets set PAYSTACK_SECRET_KEY=sk_test_xxxxxxxxxxxx
supabase secrets set RESEND_API_KEY=re_xxxxxxxxxxxx
supabase secrets set ORDER_NOTIFICATION_FROM_EMAIL="TheStrandBrand <orders@your-verified-domain.example>"
supabase secrets set SASUSYNC_API_KEY=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
supabase secrets set SASUSYNC_SENDER_ID=TheStrand
supabase secrets set ADMIN_PHONE_NUMBER=+233XXXXXXXXX
supabase secrets set PUBLIC_SITE_URL=https://thestrandbrand.com
```

Verify the sender domain and sender address in Resend before testing email.
Sasusync needs an approved sender ID before it will send under a brand name: it
is an operator-level approval requested from inside the Sasusync account, it takes
a few business days, and the name is limited to **11 characters** — so
`TheStrandBrand` (14) cannot be used and something like `TheStrand` or
`StrandBrand` has to be chosen instead. Replace all example values above with real
credentials; set secrets directly in the terminal and never send them through
chat.

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically to
Edge Functions by Supabase — you don't need to set these yourself.

## 13. Paystack Setup

1. Create an account at [paystack.com](https://paystack.com) (Ghana is
   supported).
2. Go to **Settings → API Keys & Webhooks**. Copy the **Test Public Key**
   into `VITE_PAYSTACK_PUBLIC_KEY` in `.env`, and the **Test Secret Key**
   into the Edge Function secret above.
3. Enable the payment channels you want under **Settings → Preferences**
   (Card and Mobile Money are the common choices for Ghana).
4. Use Paystack's [test cards](https://paystack.com/docs/payments/test-payments/)
   to test the full flow before going live.

Paystack's [Ghana pricing page](https://paystack.com/gh/pricing) currently lists
a 1.95% fee for local transactions. Its [Merchant Services Agreement](https://paystack.com/gh/terms?localeUpdate=true#merchant-services-agreement)
states that card-scheme rules prohibit surcharges for card payments. Do not hide
a payment surcharge in delivery fees. Confirm any cost-recovery plan with
Paystack and Ghana-qualified counsel; the safer option is to include business
costs in advertised product prices consistently across payment methods.

## 14. Webhook Setup

1. After deploying `paystack-webhook` (Section 11), find its URL — it will
   look like:
   `https://<your-project-ref>.supabase.co/functions/v1/paystack-webhook`
2. In the Paystack dashboard, go to **Settings → API Keys & Webhooks** and
   paste that URL into **Webhook URL**.
3. Paystack will now call this function on every transaction event; the
   function only acts on `charge.success` and ignores everything else.

## 15. How Authentication Works

Customers and admins use the exact same Supabase Auth system — there is no
separate hardcoded admin login. Access is held in the `admin_accounts` access
list (migration `0011_admin_access_control.sql`), and is checked two ways:
- **Frontend** (`AdminRoute.jsx`) redirects non-admins away from `/admin/*`
  for a smooth user experience.
- **Database** (RLS policies using the `is_admin()` function, which reads the
  access list) is the *real* security boundary — it enforces the same rule at
  the data layer, so even a modified frontend couldn't read/write admin-only
  data.

`profiles.role` mirrors the access list so the existing UI keeps working, but a
database trigger rejects any direct write to it. A signed-in customer cannot
promote themselves: an RLS policy forces the stored role to be unchanged, and
the trigger refuses role changes that do not come from the grant/revoke
functions. This was a real hole found and fixed on 2 October 2026 — see the
security notes in the launch checklist.

## 16. Granting and Revoking Admin Access

There is intentionally no "make me admin" button in the app. To give someone
admin access:

1. Have them register a normal account through the storefront (`/register`) and
   verify the email.
2. While signed in as an existing admin, run:
   ```sql
   select public.grant_admin_access(
     (select id from public.profiles where email = 'them@example.com'),
     'Promoted to owner'
   );
   ```
3. They log in at `/admin/login`. `/admin` becomes reachable for them.

To take access away — including your own, which is how the last admin hands over:

```sql
select public.revoke_admin_access(
  (select id from public.profiles where email = 'them@example.com'),
  'Left the business'
);
```

**This only changes access. It never deletes anything.** Orders, products,
customers and reviews are untouched. The access-list row is kept with
`revoked_at` set, and every grant, revoke and admin sign-in is written to
`admin_audit_log`, so there is a permanent record of who had access and when.

## 17. How Products Are Added

Admins add products at `/admin/products/new`. The form collects the name,
description, category, price/sale price, base stock, image uploads (stored in
Supabase Storage), and any variant options (e.g. Length: 18"/20"/22", each
with its own price adjustment and stock). Saving writes to the `products`,
`product_images`, and `product_variants` tables. Because the storefront reads
directly from these tables (filtered to `is_active = true` products), a saved
product appears on the shop immediately — no redeploy needed.

## 18. How Orders Are Processed

1. Customer checks out → frontend calls the `initialize-payment` Edge
   Function with product IDs, quantities, and delivery info (no prices).
2. The function looks up real prices/stock in the database, creates the order
   as `pending_payment`, and starts a Paystack transaction for the
   server-calculated total.
3. Customer completes payment on Paystack's hosted page and is redirected
   back to `/order-confirmation/:orderNumber?reference=...`.
4. The frontend calls `verify-payment`, which asks Paystack directly whether
   the transaction succeeded, marks the order `paid`, and safely decrements
   stock.
5. Independently, Paystack's webhook also fires and runs the same fulfilment
   logic — whichever arrives first "wins"; the second call is a no-op thanks
   to the idempotency check. This means an order still gets fulfilled even if
   the customer closes their browser right after paying.
6. Once payment is confirmed, the customer receives an email and SMS with
   their order number and preorder timing, if the provider secrets are set.
7. From there, the admin updates `status` (processing → packaged →
   dispatched → …) from the Orders section, and each change is logged to
   `order_status_history`, which powers the customer-facing tracking timeline.

Customers with an account can submit one review per product after its order
is marked delivered. Reviews remain pending until approved in Admin → Reviews.
Customers write reviews from the `/reviews` page (linked in the footer, on
product pages, and from a delivered order in the account area); the footer shows
the three most recent approved reviews on every page.

Public tracking goes through the `track_order_limited()` database function: it
requires the order number **and** a matching email/phone, and it spends one
rate-limit token per attempt, so order numbers cannot be probed in bulk.

### Abuse protection on public endpoints

Guest checkout and payment verification are unauthenticated, so they are
rate-limited with counters kept in Postgres (`0008_rate_limiting.sql`), not in
function memory — Edge Function instances are not shared, so a memory counter
resets whenever an attacker simply makes more calls.

| Scope | Limit | Window | Key |
|---|---|---|---|
| `checkout_ip` | 40 | 1 hour | Caller IP |
| `checkout_email` | 10 | 1 hour | Customer email |
| `verify_ip` | 60 | 1 hour | Caller IP |
| `verify_reference` | 20 | 1 hour | Payment reference |
| `track_order` | 15 | 10 minutes | Caller IP |

Per-IP limits are generous because many Ghanaian mobile customers share one
public IP (CGNAT); the tighter per-email limit is what actually ties a flood of
orders to one person. `track_order(text, text)` itself is revoked for `anon`
and `authenticated` so the limiter cannot be bypassed. Counters older than two
days are pruned automatically.

## 19. Development Mode

```bash
npm run dev
```

Runs Vite's dev server with hot reload at `http://localhost:5173`.

## 20. Production Deployment (Vercel)

1. Push this repository to GitHub/GitLab/Bitbucket.
2. In Vercel, **Import Project** and select the repo. Vercel auto-detects
   Vite (build command `npm run build`, output directory `dist`).
3. Add the `VITE_...` environment variables from Section 6 in Vercel's
   Project Settings → Environment Variables.
4. Set `VITE_PUBLIC_SITE_URL` to the canonical custom domain, then deploy.
   Configure the same origin in Supabase Auth **Site URL** and add the reset
   route to **Redirect URLs** (Section 10).
5. Configure the Edge Function notification secrets from Section 12, deploy
   `verify-payment`, `initialize-payment`, and `paystack-webhook`, then test a
   Paystack test payment and confirm one email and one SMS are delivered.
6. Apply database migrations `0002` through `0008`; customer preorder,
   checkout policy acknowledgement, review access, per-region delivery fees and
   public rate limiting depend on these columns, policies and functions.

## 21. Troubleshooting

| Symptom | Likely cause |
|---|---|
| Blank product list | Migration not run, or `.env` values wrong/missing |
| "Missing VITE_SUPABASE_URL" in console | `.env` not created from `.env.example`, or dev server not restarted after editing it |
| Checkout fails immediately | Edge Functions not deployed, or `PAYSTACK_SECRET_KEY` not set |
| Payment succeeds but order stays "pending" | Webhook URL not configured in Paystack, or `verify-payment` failed — check Supabase Edge Function logs |
| Image upload fails | `product-images` bucket doesn't exist yet, or isn't public |
| Can't reach `/admin` | Account's `profiles.role` isn't set to `'admin'` (Section 16) |

## 22. Security Notes

- No secret keys ever appear in frontend code — the Paystack secret key and
  Supabase service role key live only as Edge Function secrets.
- Every order total is calculated server-side from the database at checkout
  time; the browser cannot influence the amount charged.
- Payment status is only ever set to `paid` after direct server-side
  verification with Paystack (via signature-checked webhook or redirect
  verification) — never from a frontend claim.
- Row Level Security is enabled on every table that holds customer or
  business data; customers can only read/write their own rows.
- Admin access is enforced in the database via a role column and RLS, not
  just a frontend route guard.
- Stock is decremented through a database function that rejects the update
  if there isn't enough stock, preventing negative inventory and race
  conditions between simultaneous orders.

---

# THESTRANDBRAND OWNER CONFIGURATION

Everything below is in **`src/config/siteConfig.js`** — edit this one file
and redeploy to update it everywhere:

| Setting | Field |
|---|---|
| WhatsApp number | `whatsappNumber` (digits only, country code first, e.g. `233241234567`) |
| Instagram | `instagramUrl` |
| TikTok | `tiktokUrl` |
| Snapchat | `snapchatUrl` |
| Contact email | `contactEmail` |
| Hero images/text | `heroSlides` array |
| Announcement bar text | `announcementBar` |
| Delivery fees | Not here: **Admin → Settings → Delivery fees** (per region, charged server-side) |

Supabase and Paystack credentials go in `.env` (frontend keys) and Supabase
Edge Function secrets (server-side keys) — see Sections 6 and 12 above.

The privacy, cookie, terms, and refund policies describe the current app
behavior and owner-provided rules. Have them reviewed by a Ghana-qualified
professional before launch. Confirm the real support email and Instagram
account before publishing.

---

## Final Checklist

### Files Created
This section is retained for the initial project handoff. Current migration
and deployment requirements are listed below.

### Supabase Migrations Created
- `0001_init.sql` (base schema, RLS policies, helper functions, seed data)
- `0002_product_preorders.sql` (preorder availability and order variant IDs)
- `0003_unique_verified_reviews.sql` (one verified review per product/order)
- `0004_refund_policy_acceptance.sql` (record checkout policy acceptance)
- `0005_bind_reviews_to_delivered_order.sql` (bind review authorization to the delivered order)
- `0006_harden_function_search_paths.sql` (secure privileged function search paths)
- `0007_delivery_rates.sql` (delivery fees for Ghana regions)
- `0008_rate_limiting.sql` (shared rate-limit counters for public endpoints)
- `0009_expire_abandoned_orders.sql` (the `expired` order status; the automatic hourly cron that used to set it was removed in `0029_remove_order_cleanup.sql`, so `expired` is now only ever set manually by an admin)
- `0010_admin_role_protection.sql` (stop customers self-promoting to admin)
- `0011_admin_access_control.sql` (admin access list, audit trail, sign-in throttling)
- `0029_remove_order_cleanup.sql` (removes the automatic hourly `expire-abandoned-orders` cron job and the `expire_abandoned_orders()` function it ran; cleanup is now manual)
- `0030_admin_clear_expired_failed.sql` (two admin-only, SECURITY DEFINER functions — `admin_preview_expired_failed_orders()` for the preview and `admin_clear_expired_failed_orders()` for the actual clear — plus an audit trail entry)

### Edge Functions Created
- `initialize-payment`, `verify-payment`, `paystack-webhook`

### Environment Variables Required
- Frontend (`.env`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
   `VITE_PAYSTACK_PUBLIC_KEY`, `VITE_PUBLIC_SITE_URL`
- Edge Function secrets: `PAYSTACK_SECRET_KEY`, `RESEND_API_KEY`,
  `ORDER_NOTIFICATION_FROM_EMAIL`, `SASUSYNC_API_KEY`, `SASUSYNC_SENDER_ID`,
  `ADMIN_PHONE_NUMBER`, `PUBLIC_SITE_URL`

### Manual Setup Steps Remaining
1. In Paystack, verify the business account and confirm the live webhook URL. A production payment succeeded on 30 September 2026, but the webhook dashboard setting and a refund test still need owner verification.
2. Verify the current Brevo sender and send a safe authentication email. Brevo handles Supabase Auth mail; Resend is currently used by order-confirmation emails; Sasusync is used for order SMS. Configure only providers you intend to use.
3. Review the Supabase plan and enable leaked-password protection/backups before relying on the free tier for production.
4. Run `supabase functions deploy initialize-payment verify-payment` so the new rate limits take effect, and re-run `npm run build` for the updated checkout and tracking pages.
5. Confirm the Instagram handle and have the refund, privacy, cookie, and terms pages reviewed by Ghana-qualified counsel.
6. Add the production sitemap to Google Search Console.
7. Run `npm run build` before future frontend deployments.

### How to Run the Project
```bash
npm install
cp .env.example .env   # then fill in your keys
npm run dev
```

### How to Test Payments Safely
Use Paystack **test mode** keys (they start with `pk_test_` / `sk_test_`) and
their [documented test cards](https://paystack.com/docs/payments/test-payments/)
— test transactions never move real money. Switch to live keys only once
you've verified the full checkout → webhook → order-status flow end to end.

### How to Grant Admin Access
Register normally through `/register`, verify the email, then while signed in as
an existing admin run in the Supabase SQL Editor:
```sql
select public.grant_admin_access(
  (select id from public.profiles where email = 'them@example.com'),
  'Promoted to owner'
);
```
Then they log in at `/admin/login`. Revoking is `public.revoke_admin_access(...)`
and never deletes any data. See section 16.

---

**A note on how this project was generated:** this codebase was written in an
environment without internet access, so `npm install` / `npm run build`
could not be run here to verify a clean production build, and no live
Supabase project or Paystack account was connected to test the flows
end-to-end. Please run `npm install && npm run build` as your first step
after downloading this project, and work through the checklist above before
considering it launch-ready.
