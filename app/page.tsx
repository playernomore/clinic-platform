import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  Check,
  ClipboardList,
  CloudUpload,
  FileArchive,
  FileText,
  Globe,
  HardDriveDownload,
  History,
  Lock,
  MonitorPlay,
  ShieldCheck,
  Stethoscope,
  Users,
} from "lucide-react";

import { DemoRequestForm } from "@/components/marketing/demo-request-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BRAND, BRAND_CREDIT } from "@/lib/brand";
import { FAQS, SALES_ADDONS } from "@/lib/marketing/content";
import { DEMO_SLUGS, PLAN_LIST, formatLimit } from "@/lib/plans";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { isDemoModeEnabled } from "@/lib/tenant";
import { cn, formatGigabytes, formatPeso } from "@/lib/utils";

const FEATURES = [
  {
    icon: Globe,
    title: "Your own clinic website",
    text: "A mobile-first site with your doctors, services, accepted HMOs, clinic hours and photos. Your brand, not ours.",
  },
  {
    icon: CalendarClock,
    title: "24/7 online booking",
    text: "Patients book a slot from their phone in under a minute. Bot protection stops fake bookings and double-booking.",
  },
  {
    icon: MonitorPlay,
    title: "Live waiting-room queue",
    text: "Walk-ins and online bookings in one queue, with a TV display for the waiting room. No more crowding at the desk.",
  },
  {
    icon: Stethoscope,
    title: "Digital patient charts",
    text: "SOAP notes, prescriptions and medical certificates in one timeline per patient, ready during the consult.",
  },
  {
    icon: CloudUpload,
    title: "Lab results & imaging uploads",
    text: "Upload large PDFs and images straight to secure storage. Each file opens only through a link that expires in 15 minutes.",
  },
  {
    icon: FileArchive,
    title: "1-click patient export",
    text: "Hand a patient their complete record as a ZIP of PDFs, as the Data Privacy Act requires, in seconds.",
  },
  {
    icon: History,
    title: "Audit trail",
    text: "See who opened, changed or exported each record and when. Your proof of compliance if anyone asks.",
  },
  {
    icon: HardDriveDownload,
    title: "Google Drive backup",
    text: "An extra one-way copy of your records in your clinic's own Google Drive (Package B and C).",
  },
] as const;

const PAINS = [
  ["Paper logbooks and lost charts", "Searchable digital charts for every patient"],
  ["Bookings over Messenger and phone calls", "Online booking that fills your schedule for you"],
  ["A crowded waiting room and “Doc, ilan pa?”", "A live queue patients can see on the TV"],
] as const;

export default function SalesPage() {
  const demoMode = isDemoModeEnabled();

  return (
    <div id="top" className="flex-1 bg-white pb-28 text-slate-900">
      <SiteNav />

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b bg-gradient-to-b from-teal-50 to-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 py-16 md:grid-cols-[1.15fr_1fr] md:py-24">
            <div>
              <Badge className="bg-teal-100 text-teal-800 hover:bg-teal-100">
                For independent clinics in the Philippines
              </Badge>
              <h1 className="mt-5 text-4xl font-bold tracking-tight text-balance sm:text-5xl">
                Run your clinic online, from booking to patient records.
              </h1>
              <p className="mt-5 max-w-xl text-lg text-slate-600">
                {BRAND.product} gives OB-GYN, pediatric, dental, specialty and polyclinics their own website, online
                booking, a live waiting-room queue and secure digital charts. ₱0 setup, built for the Data Privacy Act
                (RA 10173).
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild size="lg" className="bg-teal-600 hover:bg-teal-700">
                  <a href="#book-demo">
                    Book a free demo <ArrowRight className="size-4" aria-hidden />
                  </a>
                </Button>
                {demoMode && (
                  <Button asChild size="lg" variant="outline">
                    <a href="#live-demo">Try the live demo</a>
                  </Button>
                )}
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
                {["₱0 setup fee", "Launch price from ₱2,490/mo", "Your data, exportable anytime"].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <Check className="size-4 text-teal-600" aria-hidden /> {item}
                  </li>
                ))}
              </ul>
            </div>
            <HeroMock />
          </div>
        </section>

        {/* Problem -> outcome */}
        <section className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-center text-2xl font-bold tracking-tight sm:text-3xl">
            From paper and chat threads to one clinic system
          </h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {PAINS.map(([before, after]) => (
              <div key={before} className="rounded-xl border p-5">
                <p className="text-sm text-slate-500 line-through decoration-rose-400">{before}</p>
                <p className="mt-2 flex gap-2 font-medium">
                  <ArrowRight className="mt-1 size-4 shrink-0 text-teal-600" aria-hidden /> {after}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20 border-y bg-slate-50">
          <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
            <SectionHeading
              eyebrow="What you get"
              title="Everything the front desk and the doctor need"
              text="One system for your patients, your secretary and your doctors, on any phone, tablet or laptop."
            />
            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-xl border bg-white p-5">
                  <span className="inline-flex size-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 font-semibold">{title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Packages */}
        <section id="packages" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16 md:py-20">
          <SectionHeading
            eyebrow="Packages"
            title="Pick the package that fits your clinic today"
            text="Launch prices for early clinics. ₱0 setup on every package, and you can upgrade any time."
          />
          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {PLAN_LIST.map((plan) => {
              const featured = plan.tier === "B";
              return (
                <div
                  key={plan.tier}
                  className={cn(
                    "relative flex flex-col rounded-2xl border bg-white p-6",
                    featured && "border-teal-600 shadow-lg ring-1 ring-teal-600",
                  )}
                >
                  {featured && (
                    <span className="absolute -top-3 left-6 rounded-full bg-teal-600 px-3 py-0.5 text-xs font-semibold text-white">
                      Most popular
                    </span>
                  )}
                  <p className="text-sm font-medium text-slate-500">Package {plan.tier}</p>
                  <h3 className="text-xl font-bold">{plan.name}</h3>
                  <p className="mt-4 text-4xl font-bold">
                    {formatPeso(plan.launchPricePhp)}
                    <span className="text-base font-normal text-slate-500">/mo</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Launch price · regular <span className="line-through">{formatPeso(plan.regularPricePhp)}</span>/mo
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatPeso(plan.setupFeePhp)} setup · {plan.term}
                  </p>
                  <dl className="mt-5 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                    <Limit label="Doctors" value={formatLimit(plan.maxDoctors)} />
                    <Limit label="Staff" value={formatLimit(plan.maxStaff)} />
                    <Limit label="Branches" value={plan.branches.replace(/ branch(es)?$/, "")} />
                    <Limit
                      label="Storage"
                      value={`${formatGigabytes(plan.storageQuotaBytes)}${plan.tier === "C" ? "+" : ""}`}
                    />
                  </dl>
                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex gap-2">
                        <Check className="mt-0.5 size-4 shrink-0 text-teal-600" aria-hidden />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-6 grid gap-2">
                    <Button asChild className={featured ? "bg-teal-600 hover:bg-teal-700" : ""} variant={featured ? "default" : "outline"}>
                      <a href="#book-demo">Book a demo</a>
                    </Button>
                    {demoMode && (
                      <Button asChild variant="ghost" size="sm">
                        {/* Full page load so proxy.ts can switch the tenant. */}
                        <a href={`/?demo=${DEMO_SLUGS[plan.tier]}`}>See the Package {plan.tier} demo</a>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Add-ons */}
        <section id="add-ons" className="scroll-mt-20 border-y bg-slate-50">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <SectionHeading
              eyebrow="Add-ons"
              title="Pay only for the extras you use"
              text="Add-ons work with every package, Package C included, and can be switched on or off anytime."
            />
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {SALES_ADDONS.map((addon) => (
                <div key={addon.key} className="rounded-xl border bg-white p-5">
                  <h3 className="font-semibold">{addon.name}</h3>
                  <p className="mt-3 text-2xl font-bold">
                    {addon.price} <span className="text-sm font-normal text-slate-500">{addon.unit}</span>
                  </p>
                  <p className="mt-2 text-sm text-slate-600">{addon.blurb}</p>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Email booking confirmations and reminders are free on every package.
            </p>
          </div>
        </section>

        {/* Live demo */}
        {demoMode && (
          <section id="live-demo" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16 md:py-20">
            <SectionHeading
              eyebrow="Live demo"
              title="Click around a real clinic before you talk to us"
              text="Three sample clinics with fictional patients. Open the public website a patient sees, or sign in to the staff app as the owner, doctor or secretary."
            />
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {PLAN_LIST.map((plan) => (
                <div key={plan.tier} className="rounded-xl border p-5">
                  <p className="text-sm text-slate-500">Package {plan.tier}</p>
                  <h3 className="font-semibold">{plan.name} demo</h3>
                  <div className="mt-4 grid gap-2">
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/?demo=${DEMO_SLUGS[plan.tier]}`}>
                        <Globe className="size-4" aria-hidden /> Clinic website & booking
                      </a>
                    </Button>
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/login?demo=${DEMO_SLUGS[plan.tier]}`}>
                        <ClipboardList className="size-4" aria-hidden /> Staff app: queue & charts
                      </a>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Use the floating Sales demo bar at the bottom to switch packages, or its exit button to come back here.
            </p>
          </section>
        )}

        {/* Privacy */}
        <section id="privacy" className="scroll-mt-20 bg-slate-900 text-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-6 py-16 md:grid-cols-2 md:py-20">
            <div>
              <p className="text-sm font-semibold tracking-wide text-teal-300 uppercase">Data privacy</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight">Built for the Data Privacy Act (RA 10173)</h2>
              <p className="mt-4 text-slate-300">
                Medical records are sensitive personal information. {BRAND.product} is designed so your clinic can
                protect them and prove it.
              </p>
            </div>
            <ul className="grid gap-4 text-sm sm:grid-cols-2">
              {[
                [Lock, "Clinic-only access", "Each clinic's patients and files are walled off from every other clinic."],
                [FileText, "Expiring file links", "PDFs and images open through private links that expire in 15 minutes."],
                [History, "Full audit trail", "Every view, change and export is logged with who and when."],
                [Users, "Role-based staff access", "Owners, doctors and secretaries each see only what they need."],
              ].map(([Icon, title, text]) => {
                const I = Icon as typeof Lock;
                return (
                  <li key={title as string} className="rounded-xl bg-white/5 p-4">
                    <I className="size-5 text-teal-300" aria-hidden />
                    <p className="mt-2 font-semibold">{title as string}</p>
                    <p className="mt-1 text-slate-300">{text as string}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-6 py-16 md:py-20">
          <SectionHeading eyebrow="FAQ" title="Questions clinics ask us" />
          <div className="mt-10 divide-y rounded-xl border">
            {FAQS.map((item) => (
              <details key={item.q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {item.q}
                  <span className="text-teal-600 transition group-open:rotate-45" aria-hidden>
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm text-slate-600">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Book a demo */}
        <section id="book-demo" className="scroll-mt-20 border-t bg-gradient-to-b from-teal-50 to-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-6 py-16 md:grid-cols-[1fr_1.4fr] md:py-20">
            <div>
              <p className="text-sm font-semibold tracking-wide text-teal-700 uppercase">Book a demo</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight">See {BRAND.product} with your own clinic in mind</h2>
              <p className="mt-4 text-slate-600">
                A free 30-minute walkthrough, online or at your clinic. We&apos;ll show you booking, the queue and charts,
                and recommend the right package. No commitment.
              </p>
              <ul className="mt-6 space-y-2 text-sm">
                {[
                  "We reply within one business day",
                  "Setup in days, not months, with ₱0 setup fee",
                  "We help move your existing patient list",
                ].map((item) => (
                  <li key={item} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-teal-600" aria-hidden /> {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl border bg-white p-6 shadow-sm">
              <DemoRequestForm turnstileSiteKey={turnstileSiteKey()} />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Logo />
            <p className="mt-1">
              © {BRAND.company}. {BRAND.tagline}.
            </p>
          </div>
          <nav className="flex gap-5">
            <a href="#packages" className="hover:text-slate-900">
              Packages
            </a>
            <a href="#privacy" className="hover:text-slate-900">
              Data privacy
            </a>
            <Link href="/login" className="hover:text-slate-900">
              Clinic staff login
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-bold text-slate-900", className)} title={BRAND_CREDIT}>
      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-teal-600 text-white">
        <ShieldCheck className="size-4" aria-hidden />
      </span>
      <span>
        VELTY<span className="text-teal-600">Care</span>
      </span>
    </span>
  );
}

function SiteNav() {
  return (
    <header className="sticky top-0 z-40 border-b bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
        <a href="#top" aria-label={`${BRAND.product} home`}>
          <Logo />
        </a>
        <nav className="hidden gap-5 text-sm text-slate-600 md:flex">
          <a href="#features" className="hover:text-slate-900">
            Features
          </a>
          <a href="#packages" className="hover:text-slate-900">
            Packages
          </a>
          <a href="#add-ons" className="hover:text-slate-900">
            Add-ons
          </a>
          <a href="#faq" className="hover:text-slate-900">
            FAQ
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/login">Staff login</Link>
          </Button>
          <Button asChild size="sm" className="bg-teal-600 hover:bg-teal-700">
            <a href="#book-demo">Book a demo</a>
          </Button>
        </div>
      </div>
    </header>
  );
}

function SectionHeading({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold tracking-wide text-teal-700 uppercase">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-bold tracking-tight text-balance">{title}</h2>
      {text && <p className="mt-3 text-slate-600">{text}</p>}
    </div>
  );
}

function Limit({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-semibold text-slate-900">{value}</dd>
    </div>
  );
}

/** A small illustrative mock of the live queue, drawn in HTML. */
function HeroMock() {
  const rows = [
    { n: 12, name: "Patient #12", status: "In consult", tone: "bg-teal-100 text-teal-800" },
    { n: 13, name: "Patient #13", status: "Waiting", tone: "bg-amber-100 text-amber-800" },
    { n: 14, name: "Patient #14", status: "Waiting", tone: "bg-amber-100 text-amber-800" },
    { n: 15, name: "Online booking 10:30", status: "Scheduled", tone: "bg-slate-100 text-slate-700" },
  ];
  return (
    <div aria-hidden className="relative hidden md:block">
      <div className="absolute -inset-4 rounded-3xl bg-teal-200/40 blur-2xl" />
      <div className="relative rounded-2xl border bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <p className="font-semibold">Today&apos;s queue</p>
          <span className="flex items-center gap-1.5 text-xs text-teal-700">
            <span className="size-2 animate-pulse rounded-full bg-teal-500" /> Live
          </span>
        </div>
        <div className="mt-4 rounded-xl bg-slate-900 p-4 text-center text-white">
          <p className="text-xs tracking-wide text-slate-400 uppercase">Now serving</p>
          <p className="text-5xl font-bold">12</p>
          <p className="text-xs text-slate-400">Dr. Santos · Room 1</p>
        </div>
        <ul className="mt-4 space-y-2">
          {rows.map((row) => (
            <li key={row.n} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
              <span>
                <span className="mr-2 font-mono text-slate-400">#{row.n}</span>
                {row.name}
              </span>
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", row.tone)}>{row.status}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
