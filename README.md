# VELTYCare

**VELTYCare by VELTY Solutions** (repository: `clinic-platform`).

Multi-tenant clinic SaaS and branded clinic website engine for independent clinics in the
Philippines (OB-GYN, Pediatrics, Dental, Specialty, Polyclinics), built with privacy by design
for the Data Privacy Act (RA 10173).

**Stack:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4, shadcn/ui) on Cloudflare Workers (OpenNext) ·
Supabase (Postgres + RLS, Auth, Realtime, Storage) · Cloudflare wildcard DNS / custom hostnames.

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in Supabase keys
npm run dev
```

Without Supabase keys the app still runs: the three demo clinic sites use built-in copies of the
seed data (`lib/demo-tenants.ts`), and `/login` explains that sign-in is not configured.

### Local Supabase

```bash
supabase start          # applies supabase/migrations and supabase/seed.sql
supabase db reset       # re-run migrations + seed from scratch
```

Demo logins (password `DemoClinic2026!`, fictional data, local/demo use only):

| Email | Access |
| --- | --- |
| `owner-a@demo.clinic.test` | Owner of Package A demo |
| `owner-b@demo.clinic.test` | Owner of Package B demo |
| `owner-c@demo.clinic.test` | Owner of Package C demo |
| `sales@demo.clinic.test` | Owner of all three, so the demo bar switches `/app` too |

## Tenant routing

`proxy.ts` (Next.js 16's replacement for `middleware.ts`) resolves the clinic for each request:

1. `?demo=<slug>` (dev or `NEXT_PUBLIC_DEMO_MODE=true`) — stored in the `demo_tenant` cookie; `?demo=off` clears it.
2. Subdomain from `x-forwarded-host` / `host`: `demo-tier-a.yourapp.ph`, or `demo-tier-a.localhost:3000` locally.
3. Custom domain (Package B/C) looked up through the `get_public_clinic` RPC.

Public traffic is rewritten to `/sites/[clinicSlug]`. `/app/*` requires a signed-in user and
redirects to `/login` otherwise. `/login`, `/auth`, `/api` and `/sites` are never rewritten.

## Sales Demo Bar

A floating bar (`components/demo-bar/`) switches between Package A, B and C live and shows
price, limits and features from `lib/plans.ts`. It is shown in `next dev` and whenever
`NEXT_PUBLIC_DEMO_MODE=true`.

## Front desk queue & patient records (Sprint 3)

- `/app/queue`: today's board (Expected, Waiting, In consult, Done). Check in, call in, complete,
  no-show, cancel, and add walk-ins. Queue numbers are issued at check-in per clinic, branch and
  Manila day (`K-05` style prefixes for multi-branch clinics). Live via Supabase Realtime on
  `appointments`, with a slow safety poll and a "Reconnecting" badge if the channel drops.
- `/app/queue/display`: full-screen waiting-room TV (numbers and doctors only, never names).
  `?branch=<name>` limits it to one branch. Tap the speaker icon to enable the call chime.
- `/app/patients` and `/app/patients/[id]`: search, chart details, visits, and files.
- Uploads go straight from the browser to Supabase Storage with a signed upload URL. The server
  checks type, size (100 MB) and `storage_used_bytes + size <= storage_quota_bytes` before
  signing, then `finalize_record_upload()` re-checks the quota with the size storage recorded.
  A trigger on `storage.objects` keeps `storage_used_bytes` correct. Files open through
  15-minute signed URLs, and each open is written to `audit_logs`.

### Demo sign-in (hosted demo)

With Supabase configured, `NEXT_PUBLIC_DEMO_MODE=true` and the server-only secret
`DEMO_LOGIN_PASSWORD` set to the seeded demo password, `/login` shows "Package A/B/C" buttons that
sign in as `owner-a/b/c@demo.clinic.test`. The password never reaches the browser. Leave the secret
unset to hide the buttons, and never turn demo mode on where real clinic data lives.

### Demo staff mode (no Supabase)

When Supabase is not configured and demo mode is on, `/login` shows "Package A/B/C" buttons
that open `/app` with fictional data held in memory (`lib/demo/staff-store.ts`, resets daily,
per server instance). The queue refreshes every 2 seconds instead of Realtime, and uploads up to
10 MB go to `/api/demo/uploads/*` in memory. These demo routes return 404 once Supabase is set.

### SQL tests

`PSQL="sudo -u postgres psql" supabase/tests/run-local.sh` applies all migrations and the seed to
a fresh local Postgres 16 (with `supabase/tests/local-stubs.sql` standing in for Supabase's
auth/storage schemas) and runs `supabase/tests/003_queue_and_records.test.sql`.

## Doctor consult, export, audit & Drive backup (Sprint 4)

- **Consult view** `/app/consult/[appointmentId]` (opened from a queue card's *Consult* button): SOAP note,
  prescription and medical certificate tabs, *Save & complete consult*, earlier notes and files. Notes are
  append-only (a correction is a new note) and printable via `/api/records/[id]/pdf`.
- **Note privacy:** written notes (`medical_records.clinical_notes`) are readable and writable by owners and
  doctors only (RLS in `004_consult_audit_drive.sql`); secretaries still upload and open files.
- **Export** `GET /api/patients/[id]/export` (owners/doctors): ZIP with `summary.pdf`, `files/`, `manifest.json`
  (SHA-256) and `README.txt`, built with `jszip` + `pdf-lib`. Charts can be large, so with
  Supabase the ZIP goes to the private `patient-exports` bucket (`{clinic_id}/{uuid}.zip`, not counted against the
  quota, deleted after 24 h) and the browser is redirected to a 15-minute signed link. Demo mode streams it.
- **Audit log** `/app/audit` (owners): date/activity filters, CSV via `/api/audit/export`. App events go through
  the `log_audit_event()` RPC (actor is always `auth.uid()`); members can no longer insert audit rows directly.
- **Google Drive backup** `/app/settings/backup` (owners, Package B/C with `drive_sync_enabled`): OAuth with the
  `drive.file` scope, refresh token AES-GCM encrypted (`DRIVE_TOKEN_KEY`) in `clinic_drive_connections`
  (service role only). Files go to `Clinic Records Backup/<patient id>/<date>-<type>-<id>.<ext>`; notes as PDFs.
  Package B: daily Cloudflare cron trigger (`wrangler.jsonc`, 3 AM Manila). Package C: also right after each upload or note.
  Needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `DRIVE_TOKEN_KEY`, `CRON_SECRET`
  and `SUPABASE_SERVICE_ROLE_KEY`; the demo simulates the connection.

## Platform admin & clinic settings (Sprint 5)

- **`/admin`** (platform admins only: `platform_admins` table, seeded with `sales@demo.clinic.test`): list every clinic with package, seats, storage and status; create a clinic (starter website + owner invite); change package A/B/C with optional seat/quota overrides (downgrades blocked while seats or storage are over the new limits); Drive backup toggle; custom domain; suspend/reactivate; add or deactivate staff. Writes use the service role server-side and leave `admin.*` audit rows on the clinic.
- **`/app/settings/site`** (owners): logo, colors, about/contact, hours, appointment length, services, HMOs, doctors (≤ `max_doctors`), branches (A 1, B 2, C unlimited), gallery (B/C). Saved through `update_clinic_site()`; images go straight to the `clinic-public` bucket at `{clinic_id}/site/{uuid}.{ext}` via a signed upload.
- **`/app/settings/staff`** (owners): invite by email, change role, deactivate/reactivate within package seats; a clinic always keeps one active owner.
- **Suspended clinics**: public website and online booking off; the staff app keeps working (queue, charts, exports).
- Clinic users still cannot change `plan_tier` or quotas (clinics stay SELECT-only under RLS).
- Demo mode: `lib/demo/clinic-registry.ts` is an editable in-memory copy of the clinics and rosters; the demo login is both platform admin and owner. Edits last until the server restarts and are per server instance.
- Invites: set `NEXT_PUBLIC_SITE_URL` so invite emails link back to `/login`.

## Booking bot protection & confirmations

- **Bot protection** on `/sites/[clinicSlug]/book` (`submitBooking`): honeypot field + minimum fill time,
  per-IP throttle (`lib/security/throttle.ts`, 5 bookings / 10 min, in memory per instance), and
  Cloudflare Turnstile verified server-side (`lib/security/turnstile.ts`) when
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` are set. If Cloudflare's siteverify is
  unreachable the booking is allowed (logged), so an outage doesn't block patients.
- **Confirmations** (`lib/notify/*`): email via Resend is the free standard for every clinic (sent when
  the patient enters an email; not stored). SMS via Semaphore is a paid add-on, only for clinics with
  prepaid SMS credits (019: `clinics.sms_credits_balance > 0`; the seed gives the Package C demo 500). Sent after the response with `after()`; no patient
  name or medical detail in the text. Results go to `booking_notifications` (no phone/email/body stored)
  and `appointments.confirmation_status` (follows SMS with the add-on, else email), shown as a
  "Confirmation sent / failed" badge on the queue.
  Logging needs `SUPABASE_SERVICE_ROLE_KEY`.
- Demo mode or missing keys: nothing is sent; the success screen shows a preview of the SMS / email.
- Env: `SEMAPHORE_API_KEY`, `SEMAPHORE_SENDER_NAME`, `RESEND_API_KEY`, `BOOKING_EMAIL_FROM`.
- **Day-before reminders** (`lib/notify/reminders.ts`, `007_reminders.sql`): Cloudflare cron trigger `0 10 * * *` (6 PM Manila)
  hits `/api/cron/booking-reminders` (`CRON_SECRET`). `claim_due_reminders()` atomically marks tomorrow's
  still-scheduled online bookings of active clinics (`reminder_sent_at`), so a visit never gets two. Email goes to
  `appointments.reminder_email` (stored only when the patient gave one and email sending is configured; kept on
  the appointment, not the chart); SMS only for add-on clinics. Logged as `booking_notifications.kind = 'reminder'`.
- **Admin**: `/admin/clinics/[id]` "Confirmations & reminders" card shows the SMS credit balance, takes manual
  credit adjustments with a reason (`admin.sms_credits_adjusted` audit row) and previews tomorrow's reminders.
  The clinic list shows an SMS credits column.

## Reports add-on

- `/app/reports` for owners and doctors: visits, completed / no-show / cancelled, online vs walk-in, unique and
  new patients, Senior/PWD visits, fees logged, average wait and consult times, visits by day and hour, by doctor,
  by branch and by payment (HMO / cash), plus confirmation and reminder message counts. Filters: preset periods or
  custom dates (max 366 days), and branch. CSV download at `/api/reports/export`.
- Paid add-on: ₱990/mo on top of any package (`clinics.reports_addon_enabled`, platform-set; `lib/plans.ts` `ADDONS`).
  Clinics without it see a blurred sample with an upsell card. Package C clinics that had it before 009 keep it.
- `008_reports_addon.sql`: `clinic_has_reports()` and `clinic_report(clinic, from, to, branch)` (clinicians only,
  raises `addon_required` / `invalid_range`). Aggregates only; no patient names leave the database.
- Audit: `reports.viewed`, `reports.exported`, `admin.reports_addon_changed`. Admin `/admin/clinics/[id]` has a
  "Reports" card to switch it on; the clinic list shows a Reports column.
- Demo mode builds a deterministic sample from the demo clinics (today comes from the live demo queue).

## Billing add-on

- Paid add-on on top of any package (`clinics.billing_addon_enabled`, platform-set; price placeholder ₱990/mo in
  `lib/plans.ts` `ADDONS`). All add-ons (SMS, Reports, Billing) are sold separately on every package, Package C included.
- `/app/billing/visit/[appointmentId]` (from the queue's "Bill" button or the consult screen): fee, OR number, HMO
  provider / LOA / amount covered, payment method, amount received. The server computes the Senior/PWD discount:
  20% of the patient's share **after** HMO coverage; VAT-registered clinics (`clinics.billing_vat_registered`, owner
  setting) also remove the 12% VAT first. Corrections are "void & rebill"; the voided bill stays with its reason.
- `/app/billing`: period / status / HMO filters, totals (charges, collected, balance, HMO receivable, Senior/PWD
  discounts), bulk HMO claim updates (submitted / paid / denied / back to pending). Every staff role can bill.
- CSV `/api/billing/export` (owners only: it has patient names and Senior/PWD IDs for the BIR sales book and HMO
  claims; audited as `billing.exported`).
- `009_billing_log.sql`: `visit_bills` (one live bill per visit, RLS read-only for members), `compute_visit_bill()`,
  `record_visit_bill()` (also sets `appointments.fee_php` = HMO share + patient due, so Reports match),
  `void_visit_bill()`, `set_hmo_claim_status()`, `set_billing_vat_registered()`; audit `billing.*`. Also redefines
  `clinic_has_reports()` to the flag only.
- Demo: `lib/demo/billing-store.ts` (30 days of sample bills; the Package C demo has Reports and Billing on).

## Online booking limits (all packages)

- Owner sets them on `/app/settings/site` → "Online booking limits" (stored in `theme_config`):
  `slotCapacity` (patients per doctor per time slot, 1–10, default 1), `maxDailyPerDoctor`, `maxDailyPerBranch`
  (whole clinic when there is one branch), and a per-doctor `doctors[].maxDaily` override. Blank = no limit.
- Daily caps count active **online** bookings only; walk-ins added by staff are never blocked.
- `010_booking_limits.sql`: `book_public_appointment()` enforces slot capacity and daily caps under the existing
  per-clinic lock (new error `day_full`); `get_online_booking_counts(clinic, from, to)` (anon, counts only, ≤62 days)
  feeds the booking page, which shows capped days as "Full" and explains when a doctor or day is full.
- Front desk queue shows "x / max online" badges per doctor / branch when limits are set.
- Demo: public demo bookings are remembered in memory so limits can be shown; the Package A demo has a daily cap of 3.

## Patient cancel / reschedule link (all packages)

- Confirmations (email, SMS with the add-on) and day-before reminders include `/m/<code>`; the booking success screen shows it too. The SMS keeps to one credit (160 characters) by shortening the clinic name and branch first.
- The page asks for the last 4 digits of the booking mobile number, then shows date, time, branch and doctor only (no name). Patients can cancel (optional reason) or reschedule to another open time with the same doctor and branch; reschedules follow the booking limits.
- Owner setting (Website settings, Online booking limits): changes close N hours before the visit (default 2), or Off. Up to 2 reschedules per booking. The queue shows "Rescheduled by patient" / "Cancelled by patient" (hover for the reason).
- `012_booking_manage.sql`: codes are 16 random characters stored only as SHA-256 hashes in `booking_manage_tokens` (RLS on, no grants). 5 wrong digit tries lock a link for 30 minutes; the app also throttles per IP. `issue_manage_token` (anon, within 15 minutes of booking, once), `issue_reminder_manage_token` (service role), `get_managed_booking`, `cancel_booking_by_patient`, `reschedule_booking_by_patient`. Audit: `public_booking.cancelled_by_patient`, `public_booking.rescheduled_by_patient`.
- Links use the clinic's custom domain, else `<slug>.NEXT_PUBLIC_ROOT_DOMAIN`, else `NEXT_PUBLIC_SITE_URL/sites/<slug>`. Demo mode keeps bookings and codes in memory.

## Hosting on Cloudflare Workers

The app deploys as a Cloudflare Worker through the OpenNext adapter
(`@opennextjs/cloudflare`). Config: `wrangler.jsonc`, `open-next.config.ts`,
and `worker.ts` (the Worker entry, which adds the two daily cron triggers).
Cloudflare is the only host; there is no Vercel deployment.

- `npm run cf:build` builds for Cloudflare (`npm run build` is unchanged).
- `npm run preview` runs the Worker locally; `npm run deploy` deploys it.
- The Cloudflare build sets `CLOUDFLARE_BUILD=1`, which turns off Cache
  Components and partial prefetching: the adapter does not support them yet
  and pages hang with them on.
- Build variables (Workers Builds > Settings): `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_DEMO_MODE`. `NEXT_PUBLIC_*`
  values are baked in at build time, so set them as build variables too.
- Runtime: set the same public values as variables, and
  `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `DEMO_LOGIN_PASSWORD` (demo only) and any email/SMS keys as
  encrypted secrets. `keep_vars` stops a deploy from wiping them.

### Two Workers: demo and production

| | Demo | Production |
|---|---|---|
| Address | demo.clinic.veltysolutions.com (and demo.care.veltysolutions.com) | veltycare.veltysolutions.com (clinic app) and controlpanel.veltysolutions.com (VELTY control panel, `/admin`) |
| Worker | `veltycare` | `veltycare-production` (`env.production` in `wrangler.jsonc`) |
| Deploy command | `npx opennextjs-cloudflare deploy` | `npx opennextjs-cloudflare deploy --env production` |
| Database | none (in-memory demo; proxy.ts returns 503 if Supabase keys are set) | hosted Supabase |
| Build variables | `NEXT_PUBLIC_DEMO_MODE=true`, `NEXT_PUBLIC_ROOT_DOMAIN`, `NEXT_PUBLIC_SITE_URL` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_ROOT_DOMAIN=veltysolutions.com`, `NEXT_PUBLIC_SITE_URL=https://veltycare.veltysolutions.com` (no demo mode) |
| Secrets | none needed | `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDFLARE_ROUTES_TOKEN`, later `CRON_SECRET` and email/SMS keys |

**Control panel address.** In production `/admin` answers only on controlpanel.veltysolutions.com
(`lib/control-panel.ts`, `proxy.ts`); on every other address it is a 404, and other paths on the control panel
address redirect to `/admin`. Supabase Auth needs `https://controlpanel.veltysolutions.com/**` in its redirect URLs for
staff password resets. Local dev and demo deployments keep `/admin` everywhere.

**VELTYStudio and VELTY Inventory in the control panel.** `/admin/studios` lists every VELTYStudio studio and can
extend a trial, mark it paid, suspend or reactivate it. It calls VELTYStudio's signed platform API
(`lib/products/studio.ts`, `lib/platform/signature.ts`); set the same secret `VELTY_PLATFORM_SECRET` (32+ random
characters) on `veltycare-production` and on VELTYStudio's production Worker, and optionally
`VELTYSTUDIO_PLATFORM_URL` (default `https://veltystudio.veltysolutions.com`). Without the secret the page says
"not connected".

**VELTY Inventory stores** are managed in the same control panel at `/admin/inventory` (list, new store with
the owner's first sign-in, package and limits, QR Ph upgrade requests, team on/off). VELTY Inventory stays a
standalone app (`playernomore/velty-inventory`) on its own Supabase project; the panel reaches it with two
server-only secrets, `INVENTORY_SUPABASE_URL` and `INVENTORY_SUPABASE_SERVICE_ROLE_KEY`
(`npx wrangler secret put INVENTORY_SUPABASE_URL --env production`, same for the key). The store app signs in
with email and password only, so "New store" creates the owner's account with a temporary password that is
shown once. Store and clinic addresses share `<slug>.veltysolutions.com`, so each side refuses a slug the
other already uses.

**Clinic web addresses** are `<slug>.veltysolutions.com` (e.g. dr-reyes.veltysolutions.com). The zone's
wildcard DNS record and free Universal SSL certificate cover them. VELTYStudio uses the same zone, so each clinic
gets its own Worker route (`<slug>.veltysolutions.com/*` -> `veltycare-production`), added automatically on
trial sign-up and admin "New clinic" by `lib/cloudflare/routes.ts` when `CLOUDFLARE_ROUTES_TOKEN` (API token with
Zone > Zone > Read and Zone > Workers Routes > Edit, on veltysolutions.com only) is set. Admin can retry with "Switch on web address".
Names in `RESERVED_SLUGS` (`lib/tenant.ts`) and anything starting with `velty` can't be used by clinics, and an
address already routed to another Worker is refused. The app's own host (`NEXT_PUBLIC_SITE_URL`) is never a clinic.

Both build `main` with `npm run cf:build`. Supabase Auth needs Site URL `https://veltycare.veltysolutions.com`
and redirect URL `https://veltycare.veltysolutions.com/**` (every email link goes through `/auth/confirm?next=...`).

## Project layout

```
app/                      routes (/, /login, /app, /app/queue, /app/patients, /sites/[clinicSlug], /auth/signout)
components/ui/            shadcn/ui components
components/demo-bar/      Sales Demo Bar
components/queue/         queue board, walk-in form, TV display, live queue hook
components/records/       direct-to-storage uploader, record list
lib/supabase/             browser, server, proxy and admin (service-role, server-only) clients
lib/tenant.ts             host -> tenant resolution
lib/plans.ts              Package A/B/C limits, prices, features
lib/queue/, lib/records/  pure queue and upload rules (mirrored in SQL)
lib/staff/                signed-in staff context and data access (Supabase or demo store)
supabase/migrations/      schema + RLS + storage buckets
supabase/seed.sql         demo-tier-a / -b / -c tenants
```

## Security rules

- `SUPABASE_SERVICE_ROLE_KEY` is server-only (`lib/supabase/admin.ts` imports `server-only`).
- Never commit `.env.local`.
- Patient files live at `patient-records/{clinic_id}/{patient_id}/{uuid}.pdf` — no names or PII in paths.
- Plan tier and quotas can only be changed with the service role; clinic users cannot edit them.

## Sales page

`/` on the platform host is the VELTYCare sales page. It shows no packages or prices, and the Sales
Demo Bar is hidden there. `/pricing` (not linked, `noindex`) has the packages (`lib/plans.ts`), add-ons
(`lib/marketing/content.ts`) and live demo links: send it to clinics after their demo. Its "Book a demo" form emails each lead to `SALES_INBOX_EMAIL` through
Resend (`RESEND_API_KEY`, `BOOKING_EMAIL_FROM`). Without those it confirms the request and sends nothing.
Brand names live in `lib/brand.ts`.

Every Book a demo request is also saved as a **sales lead** (`011_sales_leads.sql`, anon RPC
`submit_sales_lead`). Platform admins work them at `/admin/leads`: status (New → Contacted → Demo
scheduled → Demo done → Won/Lost), follow-up dates, notes, and **Convert to clinic**, which opens
`/admin/clinics/new?lead=<id>` prefilled and marks the lead Won. Demo mode keeps leads in memory.

## Add-ons & Done-For-You services (014)

- Catalog: `lib/plans.ts` `UPGRADE_CATALOG`, mirrored in `public.upgrade_catalog`. Monthly add-ons
  (Dispensary ₱490, SOAP Templates ₱249, Audit Log ₱290, Extra Doctor ₱390, Extra Branch ₱490,
  Extra 25 GB ₱290), prepaid SMS credits (500 for ₱500, no expiry) and one-time services
  (Branding ₱2,500, Paper-to-Cloud ₱1,500, Facebook/Google ₱1,000, Privacy Kit ₱1,000, Training ₱1,000).
- Owners request from **Settings → Add-ons** (`/app/settings/addons`) through the Upgrade Modal
  (`components/upgrades/upgrade-modal.tsx`). There is no payment gateway: VELTY Solutions collects
  payment, then **/admin/clinics/[id] → Apply after payment** records a paid `sales_invoices` row and
  runs `apply_clinic_upgrade()` through `pay_sales_invoice()` (service role only, idempotent per line).
- `clinic_addons` holds what each clinic pays monthly; one-time services and SMS credits never count
  toward it. `clinics.max_branches` replaces `plan_max_branches(tier)` for limits: a trigger resets it to
  the package's branches plus paid Extra Branches when the package changes.

## e-Rx, lab requests & medical certificates (015)

- Doctors write **Prescription**, **Lab request** and **Medical certificate** notes from the consult page.
  SOAP specialty templates (`lib/consult/templates.ts`) unlock with the SOAP Templates add-on or Package B/C.
- **Settings → Rx & certs** (`/app/settings/documents`): clinic address/phone and logo (owner), and each
  doctor's display name, PRC, PTR, S2, specialty and signature. Images go to the private
  `clinic-branding` bucket through the service role after a strict PNG/JPEG check (`lib/settings/image-check.ts`).
- PDFs (`lib/export/pdf.ts`) carry the letterhead, signature block and, for medical certificates, a QR code
  that opens `https://[slug].veltysolutions.com/verify/[CODE]`. The public verify page shows only clinic,
  doctor, PRC, patient initials, issue date and rest days (`verify_medical_cert`, callable by anon).
- The searchable audit trail (patient filter, any date range, CSV export) needs the Audit Log add-on;
  without it, staff see the last 7 days only.

## Patient portal, teleconsult & pay-to-unlock (016)

- Staff create a portal link from the consult page or patient chart (**Patient portal → Create portal link**).
  The link is `https://[slug].veltysolutions.com/p/[CODE]`; the patient also types the last 4 digits of their
  mobile number (5 wrong tries lock it for 30 minutes). A new link turns off the old one. Codes are stored hashed.
- The portal lists visits from the last 180 days and upcoming, a **Join video consult** button while a teleconsult
  is active, and the visit's e-Rx, lab requests and medical certificates as letterhead PDFs. SOAP notes are never shown.
- **Teleconsult & payment** card on the consult page: in person / teleconsult with an https meeting link, and
  "Hold documents until paid". Held documents show as locked until staff press **Mark paid** (a fully paid visit
  bill also marks the visit paid). Patients can upload a PNG/JPG proof of payment to the private `payment-proofs`
  bucket; staff open it from the same card. Every view, download, upload and change is in the audit log.

## QR arrival check-in & lobby poster (017)

- Public mobile page `https://[slug].veltysolutions.com/checkin` (add `?branch=Name` for multi-branch clinics).
  Patients type their full name and mobile number; today's visit moves to **Waiting** with a queue number,
  the same numbering as the front desk. The ticket shows patients ahead and "now serving", refreshed every 30 s.
- No visit today? With **Website → Walk-ins can join the queue from the lobby QR code** on (default), they join as
  a walk-in after a privacy consent. Limits: one self walk-in per mobile per day, 150 per clinic per day.
  Bot checks: honeypot, fill time, per-IP throttle and Turnstile (action `checkin`) when configured.
- **Queue → Lobby QR poster** prints an A4 PDF per branch. Self check-ins show a "QR check-in" badge on the queue
  and are logged in the audit trail.

## In-Clinic Dispensary add-on (018)

- **/app/dispensary** (shown when `has_dispensary` is on; otherwise an Upgrade Modal for owners). Stock is kept per
  batch (lot, expiry, sealed boxes, loose tablets, price per tablet). Batches expiring within 60 days are amber,
  expired ones red and never sold. **Open box** turns a sealed box into loose tablets; **Adjust / Write off** needs a reason.
- Checkout takes tablets first-expiry-first-out across batches (loose first, opening boxes as needed) inside
  `dispense_sale()`, all or nothing. Senior Citizen / PWD: on eligible medicines, VAT-exempt when the clinic is
  VAT-registered, then 20% off (same math as visit billing); the ID number is required.
- Doctors press **Send to dispensary** on a saved prescription: the checkout opens with that patient and the in-stock
  medicines the Rx names (quantity from `#20`, `x 21` or `30 tabs`, on the drug line or its Sig line).
- Each sale prints an A5 **charge slip** (`/api/dispensary/sales/[id]/slip`): medicines and amounts only, patient
  initials (full name only on a Senior/PWD sale). Stock writes go only through the audited functions.

## Prepaid SMS credits (019)

- SMS confirmations and day-before reminders go out while `clinics.sms_credits_balance > 0`. Email stays free.
  The old on/off flag `clinics.sms_addon_enabled` is no longer read; clinics that had it on got a one-time
  500-credit starting balance (`starting_balance` ledger row).
- The server calls `spend_sms_credits()` (service role) **before** sending: one credit per 160-character SMS
  (153 per part when longer, max 5). It never goes below zero and charges a booking's confirmation only once.
  When Semaphore rejects the text, `refund_sms_credits()` gives the credits back (only an outstanding spend, so
  it cannot mint credits). Every change is a row in `sms_credit_ledger`.
- Owners top up with the SMS Top-Up add-on (500 credits, ₱500, applied from `/admin` after payment). The VELTY
  team can correct a balance with `adjust_sms_credits()` and a note.
- `/app/settings/addons` (owners) shows the balance, a low-balance warning under 50, the Top Up button and the
  credit history. Owners also see a banner across `/app` while credits are low.
- **SMS language**: English or Taglish, under Website > Clinic hours (`theme_config.smsLanguage`). SMS text is
  kept to plain characters (Parañaque → Paranaque) so 160 characters fit one credit.
- The confirmation badge follows SMS when a confirmation credit was spent for that booking, else email.

## Done-For-You fulfillment (020)

- **Privacy kit** (`/app/settings/privacy`, owners): name the Data Protection Officer (`set_clinic_privacy_contact()`,
  stored in `theme_config.privacy` and kept when the website is saved), then print a reception **Privacy Notice** and a
  **Data Processing Agreement** with VELTY Solutions (`/api/privacy/notice`, `/api/privacy/dpa`, audited). Both are
  templates: have a lawyer or DPO review them. The DPA lists the sub-processors in use (Google Drive only when backup is on).
- **CSV import** (`/admin/clinics/[id]`): patients from paper records (up to 2,000 rows) or dispensary opening stock and
  prices (up to 500 rows; needs the Dispensary add-on). Download the template, choose the file, **Check** (dry run with
  per-line problems), then **Import**. `admin_import_patients()` / `admin_import_medicines()` are service role only,
  re-check every row, skip patients already in the clinic (same name and the same mobile or birth date) and are audited.
- **Booking links** (`/admin/clinics/[id]`): the main `/book` link plus one per branch and doctor, with copy buttons and
  the Facebook "Book Now" and Google Business Profile steps.
- **Quotes & invoices** (`/admin/quotes`): starts with the five Done-For-You services; add catalog add-ons or custom
  lines. Draft, sent, void; turn an accepted quote into an invoice (same number); **Mark paid & apply** runs
  `pay_sales_invoice()`, which applies catalog lines to the clinic. A4 PDF at `/api/admin/quotes/[id]`.
