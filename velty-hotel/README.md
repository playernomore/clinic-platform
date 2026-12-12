# VELTY Hotel

Direct booking and front desk for Philippine boutique hotels, beach resorts and
transient houses, served at **`https://hotel.veltysolutions.com`** (`app_slug: 'hotel'`).
Each property's booking portal is `hotel.veltysolutions.com/<property-slug>`.

**Stack:** React 19 + Vite + Tailwind CSS 4 · Supabase (Postgres, Auth, Realtime, RLS)
· Cloudflare Pages + Pages Functions · R2 (`VELTY_BUCKET` → private bucket
`velty-hotel-vault`). Database schema **`hotel`**; read-only access to VELTY
Admin's **`core.*`** through approved functions. No Vercel.

This app lives in its own folder of `clinic-platform` and shares nothing with the
VELTY Care Next.js app beyond conventions (tenant slugs, SC/PWD math, idempotent SQL).

## Screens

| Path | Who | What |
| --- | --- | --- |
| `/` | Everyone | Landing page with `#pricing` (Packages A / B / C, add-ons) and **Sign In**. Footer links to `veltysolutions.com`. |
| `/login` | Staff | Sign in once on any phone, tablet or PC (bring your own device), then pick the property (Package C owners have two). The pick is kept on that device. |
| `/<slug>` | Guests | 0%-commission booking portal: dates + guests → live availability with weekday (Sun–Thu) and weekend (Fri–Sat) rates, guest details and a GCash / Maya / QR Ph deposit screenshot. Cloudflare Turnstile. Footer: "Powered by VELTY Solutions". |
| `/<slug>/wifi?t=…` | Guests | The stay's own WiFi login (network, surname username, password), with **Show / Copy**, **Save my password** and **Make a new random password**. |
| `/frontdesk` | Front desk | Tape chart (rooms × 14 days). Click a booking for its folio: **Verify Deposit**, **Check-In**, **Add Room Charge**, **SC/PWD discount** (name, ID type, OSCA / PWD ID number per guest; nothing else, no ID photos), **Settle folio & check out** (needs a zero balance and the **Manual BIR Sales Invoice Ref #**; sets the room to `dirty`), **Print** guest folio summary / booking slip on 58mm, 80mm or A4. Click an empty cell for a walk-in / Facebook / Viber booking. |
| `/frontdesk/housekeeping` | Room attendants | Phone-first room cards; **Mark Clean & Ready** updates the front desk live. |
| `/frontdesk/setup` | Owners, managers | Room types (capacities, Sun–Thu / Fri–Sat and extra-guest rates), rooms (up to the package's room limit), OTA import links with last-sync status, each type's export link with **Copy** / **New link**, up to 8 photos per type, Guest WiFi. |
| `/frontdesk/chat` | All staff | Internal chat: channels, direct messages, photos and files, live, unread badges. |
| `/frontdesk/files` | All staff | Shared files for the whole team plus files shared in chats you can see. |
| `/frontdesk/reports` | Owners, managers | DOT monthly occupancy report (Package C, or the DOT add-on): room nights, occupancy, arrivals and guest nights by nationality, **Download CSV**. |
| `/frontdesk/billing` | Owner | Package, status, usage against limits (rooms, desk seats, properties, storage), **Send a payment proof** to VELTY Admin, recent proofs. |

Coming in the marketing phase: `/for/beach-resorts`, `/for/transient-homestays`,
`/for/boutique-hotels`, and the zero-write `/demo?niche=…` sandbox.

## Guest folio vs. BIR invoice

VELTY Hotel prints a **Guest Folio Summary** (statement of charges, SC/PWD
breakdown, payments, balance) and a **Booking Acknowledgement**. Both say
**"NOT AN OFFICIAL RECEIPT · NOT A BIR SALES INVOICE"** at the top. VELTY never
numbers or issues BIR invoices (it is not an accredited CAS / POS). The hotel
writes its own manual BIR Sales Invoice; staff type its number at check-out, which
settles the folio (`folios.bir_invoice_ref`, unique per property) and prints it on
the summary as a cross-reference. Slips are plain monospace text sized for 58mm
(32 columns), 80mm (48) or A4 (80) and go through the browser's print dialog, so
any printer the device reaches works: Bluetooth thermal printers via RawBT on
Android, AirPrint on iPhone / iPad, USB on a PC. Code: `src/print/`.

## Packages

| | A | B | C |
| --- | --- | --- | --- |
| Monthly / annual (per month) | ₱1,490 / ₱1,265 | ₱3,490 / ₱2,965 | ₱7,490 / ₱6,365 |
| Rooms | 8 | 25 | 75 across 2 properties |
| Staff | 2 front-desk seats | Unlimited | Unlimited |
| R2 storage | 15 GB | 50 GB | 150 GB |
| Extras | | iCal sync, VELTY Dine folio sync, daily Drive backup | + DOT & LGU reports, real-time Drive sync |

Add-ons: OTA iCal Sync (+₱390/mo on A), DOT Tourism Reports (+₱290/mo), +10 Extra
Rooms (+₱490/mo), Prepaid SMS (₱500 / 500 credits). The source of truth is VELTY
Admin: `core.tenant_subscription()` + `core.plan_limits()`, merged with add-ons by
`hotel.entitlements(tenant)`. The database enforces the caps whoever writes (room,
desk-seat and property triggers; storage per tenant in `reserve_storage()`); a
`suspended` subscription blocks new bookings while staff keep reading and exporting.
`server/packages.ts` holds prices for display only. Built in this phase: limits,
iCal and DOT gates. Not built yet: VELTY Dine sync, Google Drive backup, LGU report,
SMS credits.

## Cloudflare Pages Functions

| Route | Purpose |
| --- | --- |
| `GET /api/property?property=<slug>` | The property (by `?property=` or the `x-velty-property` header): public info, package entitlements, room types, public Supabase config. |
| `GET /api/config` | Public Supabase config for `/login`. |
| `POST /api/billing/proof` | Owner. Payment screenshot to R2 `tenants/<tenant>/billing/`, then `hotel.submit_payment_proof()` → `core.submit_payment_proof()` for VELTY Admin to verify. |
| `GET /api/availability` | `search_availability()` for the dates and guests. |
| `POST /api/bookings` | Multipart: checks Cloudflare Turnstile, stores the deposit screenshot in R2 (`properties/<id>/deposits/…`, type sniffed, ≤ 8 MB, counted against the tenant's package storage) then `create_direct_booking()`. |
| `GET /api/files?key=` | Staff-only (Supabase JWT + membership) viewer for deposit screenshots. |
| `GET /api/ical/<token>(.ics)` | Live iCal feed of fully booked dates per room type for Airbnb / Agoda / Booking.com. |
| `POST/DELETE /api/room-photo` | Owners, managers. Room photos to R2 `properties/<id>/photos/`, listed in `room_types.photos_r2_keys`. |
| `POST/GET/DELETE /api/staff-files` | Staff. Chat and shared files to R2 `properties/<id>/staff-files/` (photos, PDF, Word / Excel / PowerPoint, TXT, CSV; type sniffed from the bytes; ≤ 20 MB; counted against the package storage). `GET ?id=` serves a file only to people who can see its chat; `DELETE ?id=` (uploader, manager, owner) deletes the object and gives the space back. |
| `GET /api/photo?key=` | Public, cached. Serves only keys listed on a room type, so private files can't leak through it. |
| `GET/POST /api/wifi` | Public, by the guest's 48-character link token. Shows the stay's WiFi login; the guest sets or rolls their password (8–32 of `A-Z a-z 0-9 ! @ # $ % * . _ -`, max 20 changes a stay). |
| `GET /api/wifi/router-feed` | `Bearer <router key>` only. Every login that should work now, as JSON or (`?format=mikrotik`) a RouterOS 7 script. |
| `POST /api/cron/ical-sync` | `Bearer CRON_SECRET` only. Pulls each room's `ical_import_url` (Package B / C, or the iCal add-on) and applies it with `sync_ical_blocks()`. |

## OTA calendar import

Paste the Airbnb / Agoda / Booking.com export link into `rooms.ical_import_url`.
Every 15 minutes `cron-worker/` (a separate tiny Worker, since Pages has no cron)
calls `/api/cron/ical-sync`. Each event becomes a confirmed booking with source
`airbnb_ical` / `agoda_ical` / `bookingcom_ical` / `other_ical`, keyed by its UID;
moved events are updated, future events that disappear are cancelled, and a failed
fetch never cancels anything. An event that overlaps a stay already on the room is
not imported: the room shows ⚠ on the tape chart with the conflict count.
Imported blocks also flow into the export feed, so an Airbnb booking blocks Agoda.

Deploy the Worker: `cd cron-worker && npx wrangler deploy -c wrangler.toml`, set
`SYNC_URL` to any property's `/api/cron/ical-sync`, and
`npx wrangler secret put CRON_SECRET` with the same value as the Pages secret.

## Guest WiFi

Like city hotel chains that hand you a WiFi username and password at check-in:

* **Check-In** gives the stay its own login: username = the guest's **surname**
  (`Juan dela Cruz` → `delacruz`, `Santos, Ana` → `santos`; a second Santos at the
  same time gets `santos102`), password = 8 random characters without look-alikes.
  The folio shows it with **Copy guest link**, a **QR code** to scan at the desk,
  **Print slip** (for the key card sleeve: login plus two QR codes, one to join the
  open guest SSID and one for the guest's page) and **New password & link**.
* **The guest controls it** from the link (send it by SMS / Viber): see it, set
  their own password, or roll a new one. Devices on the old password are signed out
  at the router's next sync. Owners can turn guest changes off.
* **Check-Out**, cancellation, or check-out time + grace hours ends it. The next
  guest in the room gets a new login; nothing carries over.
* Turn it on in `/frontdesk/setup` → **Guest WiFi** (network name, devices per room, grace hours).

**Router.** The router pulls `GET /api/wifi/router-feed` every minute with a router
key made in `/frontdesk/setup` (stored only as a SHA-256 hash), so nothing has to reach into
the resort's network through NAT. MikroTik (RouterOS 7, hotspot already set up on
the guest SSID): `/frontdesk/setup` shows the two commands to paste; the generated script only
touches hotspot users whose comment starts with `velty`, keeps the `velty-guest`
profile's `shared-users` at the devices-per-room setting, and signs out removed users
and changed passwords. **Not yet tried on a real router**: test on the property's
model before go-live. TP-Link Omada, UniFi or a FreeRADIUS server need a small
adapter that reads the JSON feed and calls the controller's API (Omada local
hotspot users / UniFi hotspot / RADIUS `radcheck`); not built yet.

**Storage.** Router and guest both need the password itself, so it isn't hashed.
`wifi_logins` and `wifi_router_keys` have RLS on, no policies and no grants: only
role-checked functions read them, and housekeeping never sees a password.

## Tenancy

One host, path tenancy (`server/tenant.ts`, shared by the Functions and the
browser): `/<slug>` is a property; API calls carry `?property=<slug>`, added by
`apiUrl()` from the page path or the staff member's pick. App route words (`for`,
`demo`, `login`, `frontdesk`, `wifi`, …) and VELTY names can't be slugs.

A **tenant** is one VELTY customer account (`core.tenants`). Every `hotel` table
has `tenant_id NOT NULL`, copied from the row's property by a trigger (callers
can't choose it) and pinned by a composite foreign key `(property_id, tenant_id)`.
Every table also has a RESTRICTIVE `<table>_tenant_fence` policy:
`tenant_id IN (my_tenant_ids())`, on top of the per-property, per-role policies.
`supabase/tests/hotel_006_tenancy_folio.test.sql` proves no user sees or writes
another tenant's rows, even with a deliberately leaky policy added.

## Database

Run `supabase/core/core_contract.sql` first: it creates the `core` objects VELTY
Hotel reads (**names assumed** until VELTY Admin's own core migrations exist; it
only creates what is missing, so Admin's real versions always win). Then
`supabase/migrations/` in file-name order: `hotel_001_init.sql` (schema `hotel`,
rooms, bookings, folio charges, pricing, packages), `hotel_002_ota_sync_dot.sql`,
`hotel_003_setup.sql` (room limit, export links), `hotel_004_staff_chat.sql`,
`hotel_005_wifi.sql`, `hotel_006_tenancy_folio.sql` (tenant_id + fences, folios,
payments, SC/PWD entries, check-out with BIR ref, folio summary),
`hotel_007_packages_billing.sql` (desk seats, properties, storage, billing).
In Supabase, add `hotel` to **Settings → API → Exposed schemas**.

Idempotent (safe to run twice; CI proves it). Highlights:

* **RLS** on every table: the tenant fence, then `property_id` through `property_members`
  (`owner`, `manager`, `frontdesk`, `housekeeping`). Bookings, folio and room
  status change only through `SECURITY DEFINER` RPCs that check role and status.
* **No double bookings**, two layers: `check_room_availability()` takes a
  per-room transaction advisory lock before it checks, and every write RPC calls
  it in the same transaction; the `bookings_no_overlap` exclusion constraint
  (btree_gist) makes overlapping `confirmed` / `checked_in` stays on one room
  impossible regardless. Unpaid web bookings hold their room for 24 hours.
* **Realtime** publication on `rooms` and `bookings`.
* **SC/PWD (RA 9994 / RA 10754), pro-rated per head**:
  `share = room total × SC/PWD count ÷ total guests`; `base = share ÷ 1.12`
  (VAT-registered properties only); `VAT exempt = share − base`;
  `discount = base × 20%`; `net = room total − VAT exempt − discount`.
  Example: ₱5,000, 4 guests, 1 senior → ₱133.93 VAT exempt, ₱223.21 discount,
  ₱4,642.86 net. Same math in `compute_room_bill()` and `src/lib/pricing.ts`.

The Supabase CLI only picks up `<timestamp>_name.sql`, so run the files with
`psql` / the SQL editor, or the combined go-live file.

## Develop

```bash
cd velty-hotel
npm install
cp .dev.vars.example .dev.vars        # Supabase URL + anon + service-role keys
npm run pages:dev                      # build + wrangler pages dev on :8788
open "http://localhost:8788/demo-resort"
```

`npm run dev` runs Vite alone and proxies `/api` to `:8788`.

Staff accounts: create the user in Supabase Auth, then
`insert into hotel.property_members (property_id, user_id, role) values (…, …, 'frontdesk');`
(tenant_id fills itself in). Owners also go in `core.tenant_members`.

## Test

```bash
npm test                                            # pricing, packages, slips, iCal, tenant, DOT CSV
PSQL="sudo -u postgres psql" npm run test:sql       # migration ×2 + SQL tests on Postgres 16
npm run typecheck && npm run build
```

## Deploy

Cloudflare Pages project `velty-hotel`, build `npm run build`, output `dist`,
root directory `velty-hotel`. Bind the private R2 bucket `velty-hotel-vault` as
`VELTY_BUCKET` (no r2.dev access, no custom domain)
(see `wrangler.toml`), set secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `TURNSTILE_SECRET_KEY` (and put the
Turnstile site key in `TURNSTILE_SITE_KEY`; without the secret, production refuses
web bookings and only localhost / `*.pages.dev` skip the check), and add `hotel.veltysolutions.com` as the custom domain.

## Not built yet

Marketing pages (`/for/:niche`, `/demo`), Google Drive backup, VELTY Dine folio
sync, LGU report, SMS credits. Guest ID photo uploads were removed: SC/PWD logging
is name, ID type and ID number only.
