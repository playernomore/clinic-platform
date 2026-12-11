import { useEffect } from "react";

import { ADD_ONS, PACKAGES } from "../../server/packages";

/**
 * hotel.veltysolutions.com: product landing + #pricing. The niche pages
 * (/for/:niche) and the /demo sandbox come in the marketing phase.
 */
const peso = (n: number) => `₱${n.toLocaleString("en-PH")}`;

export function Landing() {
  useEffect(() => {
    document.title = "VELTY Hotel · 0%-commission booking & front desk for PH hotels and resorts";
  }, []);
  return (
    <div className="min-h-screen bg-white">
      <header className="bg-gradient-to-br from-brand-700 to-brand-900 px-4 pb-16 pt-6 text-white">
        <nav className="mx-auto flex max-w-5xl items-center justify-between">
          <span className="text-lg font-bold">VELTY Hotel</span>
          <div className="flex gap-4 text-sm">
            <a href="#pricing" className="hover:underline">Pricing</a>
            <a href="/login" className="font-semibold hover:underline">Sign In</a>
          </div>
        </nav>
        <div className="mx-auto mt-14 max-w-5xl">
          <h1 className="max-w-2xl text-4xl font-bold tracking-tight">Keep 100% of your direct bookings.</h1>
          <p className="mt-4 max-w-2xl text-lg text-brand-100">
            Booking page with GCash / QR Ph deposits, a visual room tape chart, a mobile housekeeping board and pro-rated
            Senior / PWD room math. For hotels, beach resorts and transient homestays in the Philippines.
          </p>
          <div className="mt-8 flex gap-3">
            <a href="#pricing" className="rounded-lg bg-white px-5 py-3 font-semibold text-brand-900">See pricing</a>
            <a href="/login" className="rounded-lg px-5 py-3 font-semibold ring-1 ring-white/60">Sign In</a>
          </div>
        </div>
      </header>

      <section id="pricing" className="px-4 py-16">
        <div className="mx-auto max-w-5xl">
        <h2 className="text-2xl font-bold">Pricing</h2>
        <p className="mt-1 text-stone-600">0% commission on every direct booking. Pay yearly and save 15%.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {PACKAGES.map((p) => (
            <div key={p.tier} className="rounded-2xl p-5 ring-1 ring-stone-200">
              <h3 className="font-bold">{p.name}</h3>
              <p className="mt-2 text-3xl font-bold">{peso(p.monthly)}<span className="text-base font-normal text-stone-500">/mo</span></p>
              <p className="text-sm text-stone-500">{peso(p.annualMonthly)}/mo billed yearly</p>
              <p className="mt-4 text-sm font-semibold">
                Up to {p.rooms} rooms{p.properties > 1 ? ` across ${p.properties} properties` : ""} · {p.seats} · {p.storageGb} GB
              </p>
              <ul className="mt-3 space-y-1 text-sm text-stone-700">
                {p.features.map((f) => <li key={f}>✓ {f}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <h3 className="mt-10 font-semibold">Add-ons</h3>
        <ul className="mt-2 grid gap-1 text-sm text-stone-700 md:grid-cols-2">
          {ADD_ONS.map((a) => (
            <li key={a.id}>{a.label}: {"monthly" in a ? `+${peso(a.monthly)}/mo` : peso(a.oneTime)}</li>
          ))}
        </ul>
        </div>
      </section>

      <footer className="border-t border-stone-200 py-8 text-center text-sm text-stone-500">
        VELTY Hotel is part of{" "}
        <a href="https://veltysolutions.com" className="font-semibold hover:underline" rel="noopener">VELTY Solutions</a>
      </footer>
    </div>
  );
}
