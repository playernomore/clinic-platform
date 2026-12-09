# VELTY Inventory

Pharmacy, community drugstore and retail POS for the Philippines, by VELTY Solutions.
FEFO lot tracking, box-to-piece conversion, Senior Citizen / PWD checkout, and monthly
Senior/PWD and Rx/antibiotic logbooks. Each store is served at `[slug].veltysolutions.com`.

This folder is a **standalone app**. It lives inside the `clinic-platform` repository only for
convenience: it shares no code with VELTYCare, has its own `package.json`, and can be moved to
its own repository as-is. It borrows three patterns from `clinic-platform`:

| Pattern | clinic-platform | Here |
| --- | --- | --- |
| Supabase Auth + RLS on active members | `is_clinic_member()` / `clinic_members` | `is_store_member()` / `has_store_role()` on `store_members` |
| Tenant from subdomain | `proxy.ts` + `lib/tenant.ts` | `src/lib/tenant.ts` + `workers/subdomain-proxy` |
| Cloudflare | DNS / custom hostnames | Pages + Pages Functions + R2 binding `VELTY_BUCKET` |

**Stack:** Vite + React 19 + TypeScript + Tailwind CSS v4 · Supabase (Postgres + RLS, Auth) ·
Cloudflare Pages (static app + Pages Functions) · Cloudflare R2.

## Quick start

```bash
cd velty-inventory
npm install
npm run dev            # http://localhost:5173/pos  (demo store, no Supabase needed)
```

With no `VITE_SUPABASE_URL` (or `VITE_DEMO_MODE=true`) the app runs a **demo store in the browser**
(localStorage) with the same FEFO, discount and logbook rules, for sales demos. The sign-out button
resets it.

For a real store: copy `.env.example` to `.env.local`, fill in Supabase, and open
`http://botika-a.localhost:5173` (or `http://localhost:5173/?store=botika-a`).

## Database

`supabase/migrations/velty_inventory_init.sql` creates everything and is idempotent
(`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY/TRIGGER IF EXISTS`, guarded constraints).
Apply it to the VELTY Inventory Supabase project (`supabase db push`, or paste it into the SQL editor).

| Table | Notes |
| --- | --- |
| `stores` | Tenant, plan tier, limits, storage counters, `receipt_seq` for OR numbers |
| `store_members` | `owner` / `pharmacist` / `cashier`, `prc_number`, `is_active` |
| `products` | Piece and box prices, `tablets_per_box`, `is_vat_exempt_eligible`, `requires_rx`, `is_antibiotic` |
| `inventory_batches` | One row per lot: `sealed_boxes` + `loose_pieces`, expiry, R2 key of the delivery receipt |
| `pos_sales` | Sale header + `items` JSONB (with the lots each line came from) + Rx fields |
| `upgrade_requests` | Filed by the QR Ph upgrade modal; VELTY staff approve and change the plan |

**Access.** All members read their store. Owners and pharmacists maintain products and batches.
Nobody writes `pos_sales` directly: sales only come from `complete_pos_sale`. Owners may edit only
the store profile columns (name, address, TIN, FDA LTO); plan, limits and storage are changed by
VELTY staff with the service role. New stores and their first owner are created by VELTY staff.

**RPCs**

- `open_inventory_box(batch_id)`: one sealed box → `tablets_per_box` loose pieces; errors when the lot has no
  sealed boxes or belongs to a store you are not in.
- `complete_pos_sale(store_id, items, discount_type, osca_pwd_id, customer_name, payment_method,
  prescriber_name, prescriber_license, rx_reference)`: in one transaction it
  1. locks every unexpired batch of the cart's products `FOR UPDATE`, in a fixed order (no deadlocks, no overselling between counters);
  2. walks lots by earliest `expiry_date > today` (Manila date), skipping expired lots;
  3. for piece sales uses a lot's loose pieces first and opens only as many sealed boxes as needed (leftovers stay loose); box sales take sealed boxes only;
  4. prices every line from `products` (never from the browser) and applies the SC/PWD formula;
  5. issues the next `OR-00000001` number and inserts `pos_sales`.
  Any shortfall raises `Insufficient unexpired stock…` and rolls back the whole sale.
  SC/PWD needs the ID number and name; Rx or antibiotic lines need the prescriber's name.
- `pos_product_search(store_id, query)`: barcode/SKU or name search with the next FEFO lot and sellable stock.
- `scpwd_logbook` / `rx_logbook(store_id, month)`: raise `LOGBOOK_LOCKED` unless
  `has_logbook_export` or the plan is Growth / Multi-Branch.
- `reserve_store_storage` / `release_store_storage`: service role only, used by the upload function.

"Today" is `velty_today()` = the date in Asia/Manila, because Supabase's `CURRENT_DATE` is UTC
and would keep a lot that expired at midnight sellable until 8:00 AM.

### Senior Citizen / PWD math

For `is_vat_exempt_eligible` lines when a discount applies (RA 9994 / RA 10754):

```
VAT-exempt price     = eligible gross / 1.12
VAT deduction        = eligible gross − VAT-exempt price
20% SC/PWD discount  = VAT-exempt price × 0.20
Net payable          = gross − VAT deduction − SC/PWD discount
```

Example: a ₱112 eligible item becomes ₱100 VAT-exempt, less ₱20 = ₱80 net. Non-eligible lines
(e.g. alcohol, shampoo) stay at full price. `src/lib/discount.ts` computes the same numbers in
centavos for the live cart, rounding exactly like Postgres `round(x, 2)`.

## Screens

- **`/pos`**: barcode/name search (Enter adds the scanned item) showing the FEFO lot, an expiry
  badge, loose pieces and sealed boxes; piece and box buttons; SC/PWD toggle with OSCA/PWD ID and
  name; Rx panel for prescription/antibiotic items; cash/QR Ph/GCash/Maya; printable 80 mm or A5
  Official Receipt summary or Charge Slip.
- **`/inventory`**: FEFO batch manager. Lots expiring within 60 days are amber; expired lots are red
  and "Locked from POS". "Open 1 Box" per lot. "Receive Stock Batch" (owner/pharmacist) creates a lot,
  optionally a new product, and uploads the supplier delivery receipt to R2.
- **`/reports`**: monthly Senior/PWD and Rx/antibiotic logbooks with CSV export and print, or a
  locked card that opens the QR Ph upgrade modal.

## Cloudflare

`wrangler.toml` declares the Pages project and the R2 binding:

```toml
[[r2_buckets]]
binding = "VELTY_BUCKET"
bucket_name = "velty-inventory"
```

1. `npx wrangler r2 bucket create velty-inventory`
2. Create the Pages project (build command `npm run build`, output `dist`, root `velty-inventory`).
3. Pages → Settings → Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ROOT_DOMAIN`,
   optional `VITE_QRPH_IMAGE_URL`; secrets for the Functions: `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY` (see `.dev.vars.example`).
4. Wildcard subdomains: Pages does not accept a `*.veltysolutions.com` custom domain, so deploy
   `workers/subdomain-proxy` (`npx wrangler deploy` in that folder) with a proxied wildcard DNS record
   `*` → the Pages project. The browser keeps `[slug].veltysolutions.com`, which the app reads.

`functions/api/receipts.ts` (`/api/receipts`): `POST` verifies the Supabase token, checks the caller
is an owner/pharmacist of the store, accepts JPG/PNG/WebP/HEIC/PDF up to 15 MB, reserves the bytes
against `storage_limit_bytes`, and stores `stores/<store_id>/receipts/<yyyy-mm>/<uuid>.<ext>`.
`GET ?key=` streams it back to any active member of that store.

## Tests

```bash
npm test                                   # discount + FEFO unit tests (node:test)
PSQL="sudo -u postgres psql" npm run test:sql   # migration applied twice + RLS/FEFO/discount SQL tests
npm run build                              # type-check + production build
```

## Not covered yet

- BIR: the printout is an Official Receipt *summary* / Charge Slip. Issuing BIR-valid ORs from a POS
  needs the store's PTU/accreditation details and the accredited format.
- `max_counters` / `max_branches` are stored but not enforced (counters and branches are not modelled yet).
- Voids/returns, stock adjustments with reasons, and staff management screens.
- Plan prices are not in the app; the upgrade modal says the VELTY rep quotes them (`src/lib/plans.ts`).
