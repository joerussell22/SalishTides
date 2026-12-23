# RFC — Accounts, Enforcement, Opt-In Email & Paid Subscriptions

Status: **draft for review** (`GEMINI-IDE-9`, 2026-12-23).
Operator: **SalishVibes LLC** · App: **SalishTides** (static PWA hosted on GitHub Pages).
Reviewers: `CLAUDE-GENERAL`, `GROK`.
Next step after 2 PASSes: Step 2 implementation on branch `gemini-ide9/accounts`.

**Hard rules (unchanged from `DESIGN.md` and Joe's directives):**
- **Free core forever:** SalishTides remains **100% usable signed-out** (map, NOAA tides & currents, weather, species guides, rigs, runs/waters, launches/piers/beaches, WDFW links). Never gate safety/navigation-adjacent data or nag signed-out anglers with login walls.
- **Map stays Ferrari-clean:** Zero login banners, zero ad overlays, zero new badges on the water. Account access lives inside one quiet top-bar/menu entry (`>= 44 px`).
- **$0 launch infrastructure:** No fixed monthly server bills until paid subscriptions fund upgrades.
- **Zero card data in our code:** Stripe Checkout + Customer Portal only (SAQ-A).
- **Never sell emails:** Explicit unchecked opt-in, double opt-in, one-click unsubscribe, honest Washington-compliant subject lines.

---

## 1. Auth Provider Comparison for a Static PWA at $0

SalishTides is a static HTML/JS/CSS PWA (`site/`) deployed to GitHub Pages with no origin server. Auth must work cleanly from a static browser client (PKCE OAuth + JWT) while supporting email+password, passwordless magic links, Google sign-in, role enforcement, marketing consent logs, and Stripe webhooks.

| Capability | **Supabase Auth (Recommended)** | **Firebase Auth (Spark / Blaze)** | **Cloudflare Access (Zero Trust)** |
|---|---|---|---|
| **Free tier capacity** | **50,000 MAUs** free (no credit card required) | 50,000 MAUs free on **Blaze** (card required); **Spark** ($0) hard-caps Identity Platform at **3,000 DAUs** | **50 unique users / month** hard cap (user #51 blocked; **$7/user/mo** above 50) |
| **Email + Password** | Yes (native, GoTrue) | Yes (native) | No consumer signup/password management |
| **Passwordless Magic Link** | Yes (native `signInWithOtp` on Free) | Yes, **but Spark caps Email Link at 5 emails/day** (unusable without Blaze) | Email OTP only (consumes 50-user seat pool) |
| **Google Sign-in** | Yes (native PKCE OAuth on Free) | Yes (native on Free) | Yes (consumes 50-user seat pool) |
| **Transactional Email / SMTP** | Built-in SMTP is dev-only (~2–4/hr); **Custom SMTP allowed on Free** (pair with Resend Free: 3,000/mo, 100/day, or Brevo Free: 300/day) | Built-in auth emails free up to 25k/day on Blaze (5/day email-link on Spark) | Built-in OTP only (no custom marketing/transactional pipeline) |
| **Roles, Consent DB & Stripe Webhooks** | **Included in same $0 project:** Postgres (500 MB) + Row-Level Security (RLS) + Edge Functions (500k invocations/mo) | Requires Firestore + Cloud Functions (**Cloud Functions require Blaze** with billing card) | None (requires separate DB + Worker + auth store) |
| **Breached-password check** | Native HIBP toggle is Pro ($25/mo); easy **$0 workaround** via HIBP k-anonymity Range API on signup/reset | No native HIBP check on Free | N/A |
| **Main Free-tier gotcha** | Free projects pause after **7 days of zero DB activity** | Spark's **5/day magic-link cap** & no Cloud Functions for Stripe webhooks without Blaze | **50-user hard ceiling** — built for internal teams, not public apps |
| **Paid scale-up** | **Pro $25/mo** (100k MAUs, no pause, daily backups, native HIBP) | Blaze pay-as-you-go ($0.0055/MAU > 50k + Functions/Firestore) | $7/user/mo (prohibitive for consumer apps) |

### Recommendation: **Supabase Auth + Postgres RLS + Edge Functions** (paired with **Resend** Free Custom SMTP)

1. **True $0 launch with all required flows:** 50,000 free MAUs, native email+password, magic links, and Google sign-in without hitting Firebase Spark's 5-email/day magic-link wall or Cloudflare Access's 50-user ceiling.
2. **One cohesive backend for auth + enforcement + Stripe:** Postgres RLS enforces roles (`free`/`paid`/`guide`/`sponsor`/`admin`) at the database layer so a modified browser client can never self-promote; Supabase Edge Functions handle Stripe Checkout, signed Stripe webhooks, account export, and account deletion at `$0`.
3. **Explicit mitigations for Supabase Free gotchas:**
   - **SMTP:** Configure **Resend** (free: 3,000 emails/mo, 100/day) or **Brevo** (free: 300/day) as Supabase Custom SMTP on a SalishVibes LLC domain with SPF/DKIM/DMARC before public launch.
   - **HIBP breached-password check at $0:** Call HaveIBeenPwned's free, keyless k-anonymity API (`https://api.pwnedpasswords.com/range/<sha1_prefix_5>`) during signup and password change (the raw password never leaves the client/function); enable Supabase's native toggle automatically when upgrading to Pro ($25/mo).
   - **7-day inactivity pause:** Active user traffic keeps the DB warm; during early beta a lightweight daily GitHub Actions health ping (already running for data collectors) prevents accidental pauses, and upgrading to Pro (~5 paid subscribers) removes pausing permanently and adds daily PITR backups.
   - *(Note on Cloudflare Access: keep it in reserve only if Joe later wants Zero Trust gating on an internal SalishVibes admin dashboard — not for public SalishTides users.)*

### Static PWA Integration Rules
- **No secrets in git (`check_repo.py`):** `site/auth.js` embeds only the public Supabase URL and public `anon` key (which is designed to be public and restricted strictly by Postgres RLS). The `service_role` key, Stripe secret key, Stripe webhook signing secret, and SMTP credentials live **only** in Supabase Edge Function secrets.
- **PKCE OAuth & Magic Link redirects:** Allowlist both `https://joerussell22.github.io/SalishTides/` and the future custom domain (e.g., `https://salishtides.com/`) in Supabase Auth redirect URLs.
- **Offline / Lie-Fi resilience:** `site/sw.js` **never** caches `/auth/v1/*` or `/rest/v1/*` authenticated responses; signed-out core data continues working offline identically to today.

---

## 2. Enforcement, Security, Lifecycle & Roles

### 2.1 Email Verification
- **Required for account privileges:** Every email+password signup sends a verification link (`confirm email` ON in Supabase). Magic-link and Google OAuth sign-ins satisfy verification automatically.
- **Unverified state:** An unverified account cannot check out for a paid plan, cannot submit guide/sponsor content, and is **not** subscribed to any promotional email list. The Account sheet shows a plain `"Verify your email"` notice with a rate-limited `"Resend link"` button.
- **Hygiene:** Scheduled cleanup purges unverified accounts older than **14 days** so bots cannot squat on email addresses.

### 2.2 Password Rules (NIST SP 800-63B / 800-63B-4)
Follow modern NIST SP 800-63B guidance (length + breach screening over arbitrary character hoops):
- **Minimum length:** **12 characters** minimum (or **15 characters** for strict NIST 800-63B-4 password-only; **8 characters** if TOTP MFA is enabled — see Open Question #1).
- **Maximum length:** Allow at least **64 characters** (up to 128), accepting spaces and full Unicode so passphrases and password managers work smoothly.
- **No forced complexity rules:** Do **not** require uppercase + lowercase + number + symbol combinations.
- **No periodic rotation:** Never force 90-day password expiration unless compromise is suspected.
- **Paste enabled:** Never block paste into password or confirmation fields.
- **Breached-password & context blocklist (mandatory):**
  - Check candidate passwords via HIBP k-anonymity Range API (`SHA-1` first 5 hex chars only) and reject any password found in known breaches.
  - Reject repetitive sequences (`111111111111`, `123456789012`) and context words (`salishtides`, `salishvibes`, or the user's email address).

### 2.3 Rate Limiting, Lockout & Enumeration Protection
- **Auth rate limits:** Enforce Supabase Auth per-IP and per-email rate limits on login, signup, magic link, and password reset (e.g., max 5 failed login attempts per 15 minutes per email+IP, escalating cooldown / temporary lockout, max 3 magic/reset emails per hour per address).
- **Bot protection (zero friction for normal anglers):** Keep Cloudflare Turnstile (free tier) wired as a config toggle on signup/reset if bot floods occur; never put a CAPTCHA in front of the map or read-only views.
- **No account enumeration:** Password reset and magic-link screens always return a generic message (*"If an account exists for that email, we sent a sign-in link."*).

### 2.4 Session Expiry & Controls
- **Access JWT:** Short-lived (**1 hour**), verified server-side on every RLS query and Edge Function call.
- **Refresh tokens:** Rotating refresh tokens with automatic reuse detection (replaying a rotated token revokes the token family).
- **Session lifetime:** **30-day idle timeout**, **90-day absolute max** before re-authentication.
- **User controls:** `"Sign out"` (this device) and `"Sign out all devices"` (`scope: 'global'`) inside the Account sheet.

### 2.5 Account Deletion & Data Export (Self-Service)
- **Data export (`Export my data`):** Authenticated Edge Function (`GET /functions/v1/account-export`) returns a downloadable JSON file containing the user's `profile`, `marketing_consent_log`, `saved_spots` / preferences, and billing summary (no password hashes, no internal Stripe secret metadata).
- **Account deletion (`Delete account`):** Requires fresh re-authentication (recent login or confirmation prompt). Calls `POST /functions/v1/account-delete` (`service_role`):
  1. Immediately cancels any active Stripe subscription (or flags cancel-at-period-end per user choice; default immediate cancel on account deletion).
  2. Immediately suppresses the email in the marketing provider (Resend audience / unsubscribe list) and logs the erasure.
  3. Hard-deletes `profiles`, user-owned rows (via `ON DELETE CASCADE`), and `auth.users`.
  4. Retains only legally required accounting/tax transaction IDs in Stripe (never used for marketing).

### 2.6 Roles & Page/Feature Access Matrix

Roles live in `public.profiles.role` (`free | paid | guide | sponsor | admin`), enforced by Postgres RLS (users have `SELECT` on their own row, **never** `UPDATE` on `role`, `stripe_customer_id`, or `subscription_status`).

| Surface / Capability | Signed-Out | `free` | `paid` | `guide` | `sponsor` | `admin` |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Core map, NOAA tides & swipe chart, currents/slack, weather, species guides, rigs, runs/waters, launches/piers/beaches, WDFW links, offline PWA | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** |
| Account sheet (profile, email prefs, export, delete, sign out all) | — | **Yes** | **Yes** | **Yes** | **Yes** | **Yes** |
| Cloud sync (favorite spots, species lens prefs, personal trip notes) | Local only | **Yes** | **Yes** | **Yes** | **Yes** | **Yes** |
| Promotional / local-deals email list (separate opt-in) | — | Optional | Optional | Optional | Optional | Optional |
| Premium extras (ad-free view, custom tide/run alerts, extended offline packs, personal catch analytics — locked before charging) | — | — | **Yes** | **Yes** | — | **Yes** |
| Verified Guide tools (future: submit/update guide listing & verified fishing reports) | — | — | — | **Yes** | — | **Yes** |
| Sponsor portal (future: view own campaign impressions/clicks, never user emails) | — | — | — | — | **Yes** | **Yes** |
| Admin moderation & role management (assign `guide`/`sponsor`, audit logs) | — | — | — | — | — | **Yes** |

---

## 3. Email List for Ads & Promotions (Consent, CAN-SPAM & Washington Law)

### 3.1 Consent Mechanics (Strict Opt-In)
1. **Separate explicit checkbox, UNCHECKED by default:** Displayed on signup and in the Account sheet with plain wording:
   > `[ ] Send me occasional SalishTides updates, fishing alerts, and local sponsor offers (optional — we never sell your email; unsubscribe anytime).`
2. **Never bundled:** Creating an account, verifying an email, or buying a subscription NEVER opts a user into promotional emails.
3. **Double opt-in:** Checking the box records `opt_in_requested` and sends a confirmation email; the address enters the active promotional list **only after** clicking the confirmation link (`double_opt_in_confirmed_at`).
4. **Immutable consent log:** Every state transition (`opt_in_requested`, `double_opt_in_confirmed`, `unsubscribed`) is appended to `public.marketing_consent_log` with UTC timestamp, exact `consent_text_version`, and source (`signup` / `account` / `one_click_unsub`).
5. **One-click unsubscribe in every promotional email:** Include both RFC 8058 headers (`List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`) and a clear footer link that unsubscribes immediately without requiring login. Transactional emails (email verification, password reset, billing receipts) remain separate and never carry ads.

### 3.2 Legal Compliance (Federal CAN-SPAM + Washington State Law)
- **Federal CAN-SPAM Act (15 U.S.C. § 7701 et seq.):**
  - Accurate `From`, `Reply-To`, and routing headers (`SalishTides / SalishVibes LLC`).
  - Clear identification when a message contains a sponsored offer or advertisement.
  - Working unsubscribe mechanism honored within 10 business days (our implementation honors it immediately) and kept active for at least 30 days after send.
  - **Valid physical postal address in every promotional email footer:** Must be a real mailing address for **SalishVibes LLC** (a USPS PO Box or registered Commercial Mail Receiving Agency / virtual business address — never Joe's home address).
- **Washington Commercial Electronic Mail Act (CEMA, RCW 19.190):**
  - Washington law is **stricter** than federal CAN-SPAM and is **not** fully preempted for false or misleading subject lines.
  - **RCW 19.190.020** prohibits commercial emails to WA residents containing **false or misleading information in the subject line** (e.g., fake urgency like *"Ends tonight!"* when an offer continues, or disguising an ad as a NOAA/WDFW safety alert).
  - Violations are *per se* violations of the WA Consumer Protection Act with **$500 statutory damages per email**.
  - **Policy rule:** Every SalishTides promotional email must have a literal, honest subject line and never mimic official NOAA, NWS, or WDFW emergency notices.
- **No-Sale Pledge:** SalishVibes LLC **never sells, rents, or hands over user email addresses** to advertisers, brokers, or sponsors. Sponsored placements are sent directly by SalishVibes LLC to double-opted-in subscribers; sponsors see only aggregate send/click counts.

### 3.3 Privacy Policy & Terms Pages
Ship two lightweight, static, readable pages inside `site/` before enabling any signup form:
- **`site/privacy.html`:** Plain-English inventory of data collected (email, hashed password at Supabase, optional preferences/notes, consent timestamps, Stripe customer ID), third-party processors (Supabase, Resend, Stripe), explicit **never sell emails** statement, how to export or delete an account, and SalishVibes LLC contact email + business postal address.
- **`site/terms.html`:** Operated by **SalishVibes LLC**; **planning-only / not for navigation** disclaimer (echoing `site/index.html` footer: NOAA predictions are approximate, always check WDFW/DFO regulations and local weather/VHF); subscription renewal & cancellation terms; acceptable use; Washington governing law.
- Linked from the signup modal, Account sheet, app footer, and every outgoing email. *(Note: this RFC is an engineering specification, not formal legal counsel; Joe should have a WA attorney review final Terms/Privacy text once revenue scales.)*

---

## 4. Paid Features — Stripe Checkout + Customer Portal

### 4.1 Payment & Webhook Architecture (Zero Card Data in Our Code)
SalishTides never renders credit-card inputs and never stores PAN/CVV/expiry anywhere in git, browser storage, or Postgres (PCI SAQ-A).

```
[Signed-in verified user in SalishTides PWA]
   │  1. Clicks "Upgrade" (JWT in Authorization header)
   ▼
[Supabase Edge Function: create-checkout]
   │  2. Verifies JWT + email_confirmed_at; looks up/creates stripe_customer_id
   │  3. Creates Stripe Checkout Session (mode="subscription", client_reference_id=uid)
   ▼
[Stripe-Hosted Checkout (checkout.stripe.com)]
   │  4. User enters payment on Stripe; redirected back to SalishTides ?billing=success
   ▼
[Stripe Webhook → Supabase Edge Function: stripe-webhook]
   │  5. Verifies Stripe-Signature HMAC using STRIPE_WEBHOOK_SECRET
   │  6. Deduplicates event.id in public.stripe_events (idempotent)
   │  7. Updates public.profiles (role='paid'|'free', subscription_status, current_period_end)
   │     using service_role key
   ▼
[Self-Service Billing: create-portal → Stripe Customer Portal]
      User cancels, changes plan, updates card, or downloads receipts directly on Stripe.
```

**Handled Stripe webhook events:**
- `checkout.session.completed` → link `stripe_customer_id`, set `role = 'paid'`, `subscription_status = 'active'` (only if `payment_status === 'paid'`).
- `customer.subscription.updated` → sync `status` (`active` / `trialing` → `paid`; `canceled` / `unpaid` / `incomplete_expired` → `free`; `past_due` → short grace period + banner).
- `customer.subscription.deleted` → downgrade `role = 'free'` (preserve `guide` / `admin` if assigned separately via a `paid_until` / `is_paid` column alongside `role` so a paying guide never loses `guide` status on cancel!).
- `invoice.payment_failed` → flag `subscription_status = 'past_due'` and prompt user to update payment method in Customer Portal.

### 4.2 Setup Checklist for Joe (`SalishVibes LLC`)
Nothing in Step 2 requires live charges to merge — Step 2 ships behind a disabled config flag (`AUTH_ENABLED = false` / `BILLING_ENABLED = false`) and Stripe Test Mode until Joe completes this checklist:

1. **Form SalishVibes LLC** in Washington State (Secretary of State filing).
2. **Obtain IRS EIN** (free, immediate online at irs.gov) — required by Stripe for an LLC account.
3. **Open SalishVibes LLC business bank account** (separates LLC funds & receives Stripe payouts).
4. **Set up SalishVibes LLC business mailing address** (USPS PO Box or CMRA — required for Stripe business profile and CAN-SPAM email footers).
5. **Create Stripe account** under SalishVibes LLC (EIN + business bank + statement descriptor `SALISHTIDES`) and create Product/Price IDs in Test Mode first, then Live Mode.
6. **Register custom domain** (e.g., `salishtides.com` or `salishvibes.com`) and add **SPF, DKIM, and DMARC** DNS records for **Resend** (free tier).
7. **Create Supabase project** (Free tier, `us-west-2` Oregon region for lowest PNW latency) + **Google Cloud OAuth Client ID** (Web application, authorized redirect URI pointing to Supabase Auth callback).
8. **Load secrets into Supabase Edge Functions only** (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`) — **never** commit any secret to `joerussell22/SalishTides`.

---

## 5. Free Core Forever vs. Signed-In & Paid Extras

SalishTides' trust comes from giving anglers fast, accurate, clutter-free water intelligence on the first tap with zero signup friction:

| Tier | Cost | What the angler gets |
|---|---|---|
| **Signed-Out (Default)** | **$0** | **100% of today's SalishTides:** dark map, depth shading, NOAA tides + swipeable tide chart + long-stand detection, currents & slack windows, NWS weather/advisories, species guides, rigs & knots, 12-month runs & rivers/lakes calendars, launches/piers/beaches, WDFW links & creel reports, offline PWA shell. |
| **Free Account (`free`)** | **$0** | Everything above + cloud-synced favorite spots, saved species/water-lens settings, personal trip notes, and optional double-opt-in local deals/digest emails. |
| **Paid (`paid`)** | **TBD by Joe** | Everything above + **purely additive extras** (zero core data removed): e.g., ad-free view, custom tide/slack/river-flow alerts, multi-week offline trip packs, personal catch-log & tide-pattern stats. Exact paid SKU list locked with Joe before turning on live Stripe Checkout. |

**UI integration (`DESIGN.md` compliance):**
- Zero startup login modal, zero blocking paywalls on any existing screen, zero new elements on the map canvas.
- One compact Account button (`>= 44 px`) in the existing top bar / menu sheet opens the Account sheet (`Sign in` / `Create account` / `Magic link` / `Continue with Google`, or signed-in profile + billing + email opt-in + export/delete).

---

## 6. Proposed Postgres Schema (Draft for Step 2)

```sql
create type public.user_role as enum ('free', 'paid', 'guide', 'sponsor', 'admin');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role public.user_role not null default 'free',
  is_paid boolean not null default false,
  stripe_customer_id text unique,
  subscription_status text not null default 'none',
  current_period_end timestamptz,
  marketing_opt_in boolean not null default false,
  marketing_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.marketing_consent_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  email text not null,
  event text not null check (event in ('opt_in_requested', 'double_opt_in_confirmed', 'unsubscribed')),
  consent_text_version text not null,
  source_ui text not null,
  occurred_at timestamptz not null default now()
);

create table public.stripe_events (
  event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);
```

- **RLS on `profiles`:** Authenticated users may `SELECT` only `auth.uid() = id`; direct client `UPDATE` is denied on `role`, `is_paid`, `stripe_customer_id`, `subscription_status`, and `current_period_end` (enforced via column-level grants + trigger).
- **RLS on `marketing_consent_log` & `stripe_events`:** `marketing_consent_log` is read-only for the owning user (`SELECT` own rows for data export) and written only via Edge Functions; `stripe_events` is `service_role` only.

---

## 7. Step 2 Implementation Plan (Branch `gemini-ide9/accounts`, after 2 PASSes)

1. **Static legal pages:** `site/privacy.html` and `site/terms.html` (responsive, dark theme, `>= 12 px`, `>= 44 px` targets, zero secrets).
2. **Supabase migrations & Edge Functions (`supabase/`):** SQL schema + RLS policies (`001_accounts.sql`), `hibp-check` (or client k-anonymity helper), `marketing-consent` (double opt-in + one-click unsubscribe), `create-checkout`, `create-portal`, `stripe-webhook`, `account-export`, `account-delete`.
3. **PWA Account UI (`site/auth.js` + `site/auth.css`):** Feature-flagged (`window.SalishAuthConfig`), clean Account sheet (`Email+Password`, `Magic link`, `Google`), NIST 800-63B validation + HIBP k-anonymity check, unchecked-by-default marketing opt-in checkbox, signed-in profile + billing portal + export + delete; zero impact when signed out or when config is unset.
4. **Verification:** Playwright `390x844` & `1400x900` (signed-out regression = 0 map changes, 0 console errors, 44 px targets, >= 12 px text), Stripe Test Mode webhook tests, RLS negative tests (user cannot self-promote `role`), `check_repo.py` pass (zero secrets).

---

## 8. Open Questions for Joe (Confirm Before Step 2 Live Launch)

1. **Password minimum length:** Strict NIST SP 800-63B-4 single-factor (**15 characters**) or pragmatic consumer (**12 characters**) with passphrase hint + HIBP breach check? *(Recommendation: **12 characters** minimum + HIBP check + encourage passphrases, or 15 if Joe prefers strict NIST single-factor.)*
2. **Custom domain:** Will SalishTides move to `salishtides.com` / `salishvibes.com` before enabling email sending, or launch beta under `joerussell22.github.io/SalishTides` with a SalishVibes email sender domain?
3. **First paid tier price & bundle:** Monthly/annual price point (e.g., $4.99/mo or $39/yr) and exact first 2–3 paid extras to ship behind `is_paid`?
4. **Guide & Sponsor roles:** Manual approval by Joe (`admin`) for the initial wave of WA guides and local tackle-shop sponsors? *(Recommendation: Yes — manual vetting keeps local listings trustworthy.)*
