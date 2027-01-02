# Finubria

A personal finance, lending, shared-expense, and community platform built with **React 19 + TypeScript + Vite**, **Django 5.2 + DRF**, and **PostgreSQL (Supabase)** with optional **Redis (Upstash)** real-time chat signaling.

**Tagline:** *Your Money. Your Trust. Your Control.*  
**Live Web:** `https://finubria.amplify.app` (AWS Amplify Gen 3, `ap-southeast-2`)  
**Live API:** Render Web Service (`api/`)  
**Email:** Brevo HTTPS API (`EMAIL_PROVIDER=brevo_api`)

---

## Architecture Overview

```text
Browser / Mobile Web (PWA)
   │  AWS Amplify Gen 3 (React 19 + Vite 6 + SWR In-Memory Cache)
   │  • Instant 0ms page switches with silent background sync
   │  • Green spinning header Sync button (global in-flight tracker)
   │  • Dual Auth: HttpOnly Cookie + Signed Bearer Token (iOS / Incognito safe)
   │  • Notification-only Service Worker (sw-notifications.js)
   │  • CDN-bypassing POST /version.json & /index.html deployment update popup
   ▼
Django 5.2 + DRF API (Render)
   │  23 domain apps under api/apps/
   │  • Fernet / MultiFernet field-level encryption (PAN, Aadhaar, chats, notes, AI, photos)
   │  • Versioned business records (record_id, version_number, active/current/delete flags)
   │  • Sequential display IDs (CU, RA, RR, AG, P, TX, NT, TH, MSG, RP, MA)
   ├──► PostgreSQL (Supabase) — Decimal financial ledger & encrypted media blobs
   ├──► Redis (Upstash, optional) — Real-time chat signal keys (app:chat:ver:<id>) & pub/sub
   ├──► Brevo HTTPS API — OTP, welcome, reminder, feedback, and group invite emails
   ├──► Google Gemini API — AI Assistant (fresh sessions + history + general finance) & live i18n
   └──► GitHub Actions Cron (*/10 min) — Wakes /api/v1/health/ & triggers /api/v1/reminders/run-auto/
```

---

## Core Modules & Features

| Module | Route | Backend App | Key Highlights |
| --- | --- | --- | --- |
| **Overview** | `/` | `reports` | Monthly/Yearly (`M` \| `Y`) `2026–2028` picker, instant SWR hydration, `(i)` info tooltips, KPI health badges, Cash Flow & Spending charts, All-Time Net Worth, Explore Tools carousel, Quick Add modal |
| **Transactions** | `/transactions` | `finance` | Recurring monthly schedules, Bulk Import (PDF/Excel/CSV), encrypted receipt photos, two-party approvals, **flexible monthly toggle** (`include_in_monthly_calc` + per-month `skipped_months` for gold loans/optional EMIs) |
| **Personal Finance & Budgets** | `/finance` | `finance` | Assets, Liabilities, Savings Goals, and **Salary Budget Tracker** (animated pace bars, month-pace tick, direction banner, unbudgeted spend chips) |
| **Loans** | `/loans` | `loans` | Fixed/floating loans, amortization schedule & rate-shock test, flexible EMI monthly inclusion/skip toggle, Email/WhatsApp reminders |
| **Split** | `/split` | `splits` | Shared expenses with top Search & modal popups, strict active-username verification, shareable invite links (`?join=`), **equal split includes creator/payer**, greedy debt simplification & Settle Up |
| **Mutual Agreements** | `/agreements` | `agreements` | Dual-approval physical/virtual transactions **OR External Person verification** (Full Name, validated encrypted PAN, description, **Back/Front live camera capture** + upload fallback) |
| **Groups** | `/groups` | `groups` | Clean single-line mobile chat header, FAB hiding while chatting, **Group Members modal** (view, invite, share link, remove/leave with confirmation), optimistic send + red failure retry, notifications & invite email |
| **Direct Messages** | `/messages` | `messaging` | Top Search & `+ New chat` verification popup, **optimistic send + red failure retry**, **Redis real-time signal (`● Live`)**, encrypted attachments, direct `?to=<user>&prefill=Hi!` handoff |
| **Reminders** | `/reminders` | `reminders` | Active/Completed/All tabs, `once`/`daily`/`weekly`/`monthly` repeat, live countdown pills, system push alerts, stage-aware emails, inline catch-up + GitHub Actions 10-min cron |
| **Notes** | `/notes` | `notes` | Unlimited-length encrypted personal notes (Free: 10, Plus: 50, Pro: ∞), colors, pin, solid mobile editor, closes cleanly on Save |
| **Recovery Agents** | `/recovery` | `recovery` | Agent directory with **Search**, star ratings & reviews, direct **Contact agent** (`Hi!` chat handoff), requests & agreements |
| **Feed / Community** | `/community` | `marketplace` | Finance posts with photo/PDF media preview (`MediaPreviewModal`), comments, votes, public portfolio showcase |
| **Finance Pulse Blogs** | `/blogs` | `blogs` | Inflation, GST, tax & RBI alerts with Pro access gating |
| **Reports** | `/reports` | `reports` | Cash-flow summary & **direct binary PDF/CSV download** |
| **Subscriptions & Coupons** | Modal | `subscriptions` | DB-driven Free/Plus/Pro plans + **Gift Card / Voucher / Coupon engine** (`single_user` & `campaign`, time windows, `new_users_only`, `once_per_user_any_coupon`, instant `₹0` redemption, Django Admin) |
| **AI Assistant** | Floating Orb | `assistant` | Opens with rotating personalized greetings, fresh chat session + **History** tab + **Monitor** tab, Markdown responses, full-screen toggle, PII redaction, answers personal stats + general finance/GST/RBI/news |
| **Calculator** | Floating FAB | UI | Draggable FAB with Standard Calculator, **Quick EMI** (`Paying` / `Earning`, daily breakdown), and **GST** (`+ Add` / `− Remove`, `5/12/18/28%` + custom, CGST/SGST/IGST) |
| **Profile, KYC & Permissions** | `/settings` | `accounts` | Encrypted PAN/Aadhaar/address, 80% + PAN gate, **active device tracking**, Disable vs Delete flags, global **Permissions** panel (Push Notifications status + Test alert), persistent **EN / HI / TE** language |

---

## Navigation & Performance (SWR)

- **Instant Navigation (`web/src/shared/swrCache.ts`):** Pure in-memory Stale-While-Revalidate cache stores page snapshots across Overview, Transactions, Loans, Personal Finance, Budget Tracker, Groups, Messages, Split, Agreements, Reminders, Notes, Recovery Agents, Reports, Blogs, and Community.
  - **Fresh load / F5 refresh:** shows normal initial loaders/skeletons.
  - **Page-to-page navigation:** renders cached values in `0ms` while silently refreshing in the background.
  - **Logout:** clears the entire cache immediately (`clearSwrCache()`).
- **Global Header Sync Icon (`HeaderNav.tsx`):** Automatically turns **emerald green and spins** during any background API request (ignoring tiny 2s chat `/signal/` checks). Tap to manually trigger `app:sync-tick`.

---

## Local Development

```powershell
# 1. Backend API
cd api
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver

# 2. Frontend Web (proxies /api/v1 -> Django)
cd web
npm install
npm run dev

# 3. Production Build & Type Check
cd web
npm run build   # tsc -b && vite build && node scripts/copy-spa-routes.mjs

# 4. Playwright E2E (Desktop Chrome + Tablet iPad 768x1024 + Mobile Pixel 5)
cd e2e
$env:BASE_URL="http://127.0.0.1:5173"
npx playwright test tests/founder_ux_audit.spec.ts --reporter=list
```

---

## Repository Structure

```text
.
├── .github/workflows/reminders-cron.yml  # Free 10-min Render wake + reminder cron
├── api/                                  # Django 5.2 + DRF backend (23 domain apps)
│   ├── apps/
│   │   ├── accounts/                     # Auth, Bearer+Cookie, sessions, KYC, Google OAuth
│   │   ├── agreements/                   # Mutual approvals + external photo/PAN verification
│   │   ├── assistant/                    # Gemini AI monitor, fresh chat, general finance
│   │   ├── blogs/                        # Finance Pulse blogs
│   │   ├── communications/               # Email/WhatsApp dispatch logs
│   │   ├── complaints/                   # Reports & in-app Feedback
│   │   ├── core/                         # Health, encryption, versioning, Brevo email
│   │   ├── features/                     # DB-driven feature flags & metadata
│   │   ├── finance/                      # Accounts, tx, assets, liabilities, budgets, goals
│   │   ├── groups/                       # Group chat, invites, members management
│   │   ├── loans/                        # Fixed/floating loans + flexible monthly toggle
│   │   ├── marketplace/                  # Community Feed + media preview
│   │   ├── messaging/                    # Encrypted 1:1 DM + Redis real-time signaling
│   │   ├── notes/                        # Unlimited private notes (tier-gated)
│   │   ├── notifications/                # Bell + push alert source
│   │   ├── platform_content/             # Release notes, FAQs, About/Terms, EN/HI/TE DB cache
│   │   ├── preferences/                  # Theme preference
│   │   ├── recovery/                     # Recovery agents directory, reviews, requests
│   │   ├── reminders/                    # Repeat alarms, countdowns, cron endpoint
│   │   ├── reports/                      # Financial summary (timezone & skip-month aware)
│   │   ├── splits/                       # Shared expense splitting & debt simplification
│   │   └── subscriptions/                # Free/Plus/Pro plans + Gift Card / Coupon engine
│   └── config/                           # Settings, URLs, WSGI/ASGI
├── docs/
│   ├── DATABASE_SCHEMA.md                # Table & column reference
│   └── FEATURES_AND_SECURITY.md          # Complete feature & security catalog
├── e2e/                                  # Playwright E2E (Desktop + Tablet + Mobile)
└── web/                                  # React 19 + TypeScript + Vite 6 frontend
```

---

## Documentation Links

- [docs/FEATURES_AND_SECURITY.md](docs/FEATURES_AND_SECURITY.md) — full feature catalog, encryption boundaries, migrations, and environment variables.
- [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) — PostgreSQL table & column reference.
- [AGENTS.md](AGENTS.md) — repository-wide development guidelines.
