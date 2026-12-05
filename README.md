# clinic-platform

Multi-tenant clinic SaaS and branded clinic website engine for independent clinics in the
Philippines (OB-GYN, Pediatrics, Dental, Specialty, Polyclinics), built with privacy by design
for the Data Privacy Act (RA 10173).

**Stack:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4, shadcn/ui) on Vercel ·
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

## Project layout

```
app/                      routes (/, /login, /app, /sites/[clinicSlug], /auth/signout)
components/ui/            shadcn/ui components
components/demo-bar/      Sales Demo Bar
lib/supabase/             browser, server, proxy and admin (service-role, server-only) clients
lib/tenant.ts             host -> tenant resolution
lib/plans.ts              Package A/B/C limits, prices, features
supabase/migrations/      schema + RLS + storage buckets
supabase/seed.sql         demo-tier-a / -b / -c tenants
```

## Security rules

- `SUPABASE_SERVICE_ROLE_KEY` is server-only (`lib/supabase/admin.ts` imports `server-only`).
- Never commit `.env.local`.
- Patient files live at `patient-records/{clinic_id}/{patient_id}/{uuid}.pdf` — no names or PII in paths.
- Plan tier and quotas can only be changed with the service role; clinic users cannot edit them.
