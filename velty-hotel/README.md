# VELTY Hotel

Direct booking and front desk for Philippine boutique hotels, beach resorts and
transient houses, served at `<property-slug>.veltysolutions.com`.

**Stack:** React 19 + Vite + Tailwind CSS 4 · Supabase (Postgres, Auth, Realtime, RLS)
· Cloudflare Pages + Pages Functions · R2 (`VELTY_BUCKET`). No Vercel.

This app lives in its own folder of `clinic-platform` and shares nothing with the
VELTY Care Next.js app beyond conventions (tenant slugs, SC/PWD math, idempotent SQL).

## Screens

| Path | Who | What |
| --- | --- | --- |
| `/` | Guests | Dates + guests → live availability with weekday (Sun–Thu) and weekend (Fri–Sat) rates, then guest details and a GCash / Maya / QR Ph deposit screenshot. 0% platform commission. |
| `/frontdesk` | Front desk | Tape chart (rooms × 14 days). Click a booking for its folio: **Verify Deposit**, **Check-In**, **Add Room Charge**, **SC/PWD discount**, **Check-Out** (sets the room to `dirty`). Click an empty cell for a walk-in / Facebook / Viber booking. |
| `/housekeeping` | Room attendants | Phone-first room cards; **Mark Clean & Ready** updates the front desk live. |
| `/setup` | Owners, managers | Room types (capacities, Sun–Thu / Fri–Sat and extra-guest rates), rooms (up to the plan's `max_rooms`), OTA import links with last-sync status, each type's export link with **Copy** / **New link**, and up to 8 photos per type (shrunk to 1600 px in the browser). |
<<<<<<< HEAD
| `/chat` | All staff | Internal chat. Channels **General**, **Front desk** (owner, manager, front desk), **Housekeeping**, **Management** (owner, manager); owners and managers add more and choose which roles see them. One-to-one direct messages. Photos and files in any chat, live via Supabase Realtime, unread badges (also on the front desk and housekeeping headers). Phone-first: list, then conversation. |
| `/files` | All staff | Shared files for the whole team (SOPs, rosters, price lists) plus "All, incl. chats" for files shared in chats you can see. Upload, search, open, download; the uploader, managers and owners remove. |
=======
| `/wifi?t=…` | Guests | The stay's own WiFi login (network, surname username, password), with **Show / Copy**, **Save my password** and **Make a new random password**. |
>>>>>>> origin/main
| `/reports` | Owners, managers | DOT monthly occupancy report (needs `has_dot_reports`): room nights, occupancy, arrivals and guest nights by nationality, **Download CSV**. |

## Cloudflare Pages Functions

| Route | Purpose |
| --- | --- |
| `GET /api/property` | Resolves the property from the subdomain; public info, room types, public Supabase config. |
| `GET /api/availability` | `search_availability()` for the dates and guests. |
| `POST /api/bookings` | Multipart: checks Cloudflare Turnstile, stores the deposit screenshot in R2 (`properties/<id>/deposits/…`, type sniffed, ≤ 8 MB, counted against the property's 15 GB quota) then `create_direct_booking()`. |
| `GET /api/files?key=` | Staff-only (Supabase JWT + membership) viewer for deposit screenshots. |
| `GET /api/ical/<token>(.ics)` | Live iCal feed of fully booked dates per room type for Airbnb / Agoda / Booking.com. |
| `POST /api/guest-id` | Staff (not housekeeping). Photo of the guest's ID or OSCA / PWD card to R2 `properties/<id>/guest-ids/`, linked to the booking; a replacement deletes the old photo. |
| `POST/DELETE /api/room-photo` | Owners, managers. Room photos to R2 `properties/<id>/photos/`, listed in `room_types.photos_r2_keys`. |
| `POST/GET/DELETE /api/staff-files` | Staff. Chat and shared files to R2 `properties/<id>/staff-files/` (photos, PDF, Word / Excel / PowerPoint, TXT, CSV; type sniffed from the bytes; ≤ 20 MB; counted against the 15 GB quota). `GET ?id=` serves a file only to people who can see its chat; `DELETE ?id=` (uploader, manager, owner) deletes the object and gives the space back. |
| `GET /api/photo?key=` | Public, cached. Serves only keys listed on a room type, so private files can't leak through it. |
| `GET/POST /api/wifi` | Public, by the guest's 48-character link token. Shows the stay's WiFi login; the guest sets or rolls their password (8–32 of `A-Z a-z 0-9 ! @ # $ % * . _ -`, max 20 changes a stay). |
| `GET /api/wifi/router-feed` | `Bearer <router key>` only. Every login that should work now, as JSON or (`?format=mikrotik`) a RouterOS 7 script. |
| `POST /api/cron/ical-sync` | `Bearer CRON_SECRET` only. Pulls each room's `ical_import_url` (needs `has_ical_sync`) and applies it with `sync_ical_blocks()`. |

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
* Turn it on in `/setup` → **Guest WiFi** (network name, devices per room, grace hours).

**Router.** The router pulls `GET /api/wifi/router-feed` every minute with a router
key made in `/setup` (stored only as a SHA-256 hash), so nothing has to reach into
the resort's network through NAT. MikroTik (RouterOS 7, hotspot already set up on
the guest SSID): `/setup` shows the two commands to paste; the generated script only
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

`casa-alon.veltysolutions.com` → `properties.slug = 'casa-alon'` (`server/tenant.ts`).
Reserved names (`www`, `api`, `velty*`, …) never resolve. On `localhost` and
`*.pages.dev` previews, `?property=<slug>` picks the property instead.

## Database (`supabase/migrations/`, apply in file-name order)

`velty_hotel_init.sql` (core), `velty_hotel_ota_sync_dot.sql` (iCal import, DOT report),
`velty_hotel_setup_guest_ids.sql` (room limit, export-link rotation, guest IDs),
<<<<<<< HEAD
then `velty_hotel_staff_chat.sql` (staff chat and shared files).
=======
then `velty_hotel_wifi.sql` (per-stay guest WiFi logins).
>>>>>>> origin/main

Idempotent (safe to run twice; CI proves it). Highlights:

* **RLS** on every table, scoped to `property_id` through `property_members`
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

The file keeps the requested name. The Supabase CLI only picks up
`<timestamp>_name.sql`, so either run it with `psql` / the SQL editor or copy it
to e.g. `supabase/migrations/20261210000000_velty_hotel_init.sql`.

## Develop

```bash
cd velty-hotel
npm install
cp .dev.vars.example .dev.vars        # Supabase URL + anon + service-role keys
npm run pages:dev                      # build + wrangler pages dev on :8788
open "http://localhost:8788/?property=demo-resort"
```

`npm run dev` runs Vite alone and proxies `/api` to `:8788`.

Staff accounts: create the user in Supabase Auth, then
`insert into property_members (property_id, user_id, role) values (…, …, 'frontdesk');`.

## Test

```bash
npm test                                            # pricing, iCal export/import, tenant, DOT CSV
PSQL="sudo -u postgres psql" npm run test:sql       # migration ×2 + SQL tests on Postgres 16
npm run typecheck && npm run build
```

## Deploy

Cloudflare Pages project `velty-hotel`, build `npm run build`, output `dist`,
root directory `velty-hotel`. Bind R2 bucket `velty-hotel` as `VELTY_BUCKET`
(see `wrangler.toml`), set secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `TURNSTILE_SECRET_KEY` (and put the
Turnstile site key in `TURNSTILE_SITE_KEY`; without the secret, production refuses
web bookings and only localhost / `*.pages.dev` skip the check), and add `*.veltysolutions.com` as a custom domain.

## Not in this scaffold yet

Google Drive backup and automatic deletion of guest ID photos after
checkout (Data Privacy Act retention policy to decide).
