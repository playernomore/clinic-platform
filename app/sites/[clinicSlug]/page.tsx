import { Suspense } from "react";
import Link from "next/link";
import { ChevronRight, MapPin, Navigation, Phone } from "lucide-react";

import { BookButton } from "@/components/site/book-button";
import { BranchCard, mapsHref } from "@/components/site/branch-card";
import { CtaBand } from "@/components/site/cta-band";
import { DoctorCard } from "@/components/site/doctor-card";
import { GalleryGrid } from "@/components/site/gallery-grid";
import { HmoList } from "@/components/site/hmo-list";
import { HoursTable } from "@/components/site/hours-table";
import { PageSkeleton } from "@/components/site/page-skeleton";
import { Section } from "@/components/site/section";
import { ServiceList } from "@/components/site/service-list";
import { loadSite, type SiteContext } from "@/lib/site";
import { hasPage } from "@/lib/site-pages";
import { displayHours, doctorsForBranch } from "@/lib/theme";

/** Public clinic home page. Package A is a one-page site; B and C link out to more pages. */
export default function ClinicHomePage({ params }: PageProps<"/sites/[clinicSlug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClinicHome params={params} />
    </Suspense>
  );
}

async function ClinicHome({ params }: { params: Promise<{ clinicSlug: string }> }) {
  const { clinicSlug } = await params;
  const site = await loadSite(clinicSlug, "home");
  const multiPage = hasPage(site.clinic.plan_tier, "doctors");

  return (
    <>
      <Hero site={site} />
      {multiPage ? <MultiPageHome site={site} /> : <OnePageHome site={site} />}
      <CtaBand
        bookHref={site.href("book")}
        title="Skip the line. Book online."
        text="Pick a time that works for you and get a reference number in under a minute."
      />
    </>
  );
}

function Hero({ site }: { site: SiteContext }) {
  const { clinic, theme } = site;
  const facts = [
    theme.doctors.length > 1 ? `${theme.doctors.length} doctors` : null,
    theme.branches.length > 1 ? `${theme.branches.length} branches` : theme.city,
    theme.hmos.length ? `${theme.hmos.length} HMOs accepted` : null,
    "Senior & PWD discounts",
  ].filter(Boolean);

  return (
    <section className="relative overflow-hidden bg-[var(--clinic-accent)]">
      <div
        aria-hidden
        className="absolute -top-24 -right-24 size-96 rounded-full opacity-15 blur-3xl"
        style={{ background: "var(--clinic-primary)" }}
      />
      <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.4fr_1fr] lg:items-center">
        <div>
          {theme.specialty && (
            <p className="text-sm font-semibold tracking-wide text-[var(--clinic-primary)] uppercase">
              {theme.specialty}
            </p>
          )}
          <h1 className="mt-2 text-4xl font-bold tracking-tight sm:text-5xl">{clinic.name}</h1>
          {theme.tagline && <p className="mt-4 max-w-xl text-lg text-muted-foreground">{theme.tagline}</p>}
          <div className="mt-8 flex flex-wrap gap-3">
            <BookButton href={site.href("book")} />
            {theme.phone && (
              <a
                href={`tel:${theme.phone.replace(/[^\d+]/g, "")}`}
                className="inline-flex h-11 items-center gap-2 rounded-md border bg-background px-5 font-medium hover:bg-muted"
              >
                <Phone className="size-4" aria-hidden /> Call {theme.phone}
              </a>
            )}
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-muted-foreground">
            {facts.map((fact) => (
              <li key={fact} className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-[var(--clinic-primary)]" aria-hidden /> {fact}
              </li>
            ))}
          </ul>
        </div>
        <HoursTable rows={displayHours(theme)} />
      </div>
    </section>
  );
}

/** Package A: everything on one page, with anchors for the header nav. */
function OnePageHome({ site }: { site: SiteContext }) {
  const { theme } = site;
  const address = theme.address ?? theme.branches[0]?.address ?? theme.city;

  return (
    <>
      <Section id="doctor" eyebrow="Your doctor" title="Meet your doctor" description={theme.about}>
        <div className="space-y-4">
          {theme.doctors.map((doctor) => (
            <DoctorCard key={doctor.id} doctor={doctor} branches={theme.branches} featured />
          ))}
        </div>
      </Section>

      {theme.services.length > 0 && (
        <Section id="services" eyebrow="Services" title="How we can help" tinted>
          <ServiceList services={theme.services} />
        </Section>
      )}

      <Section id="hours" eyebrow="Plan your visit" title="Hours & HMOs">
        <div className="grid gap-4 md:grid-cols-2">
          <HoursTable rows={displayHours(theme)} />
          <HmoList hmos={theme.hmos} />
        </div>
      </Section>

      {address && (
        <Section id="location" eyebrow="Location" title="Find us" tinted>
          <div className="flex flex-col gap-4 rounded-xl border bg-card p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="flex gap-2">
              <MapPin className="mt-0.5 size-5 shrink-0 text-[var(--clinic-primary)]" aria-hidden /> {address}
            </p>
            <a
              href={mapsHref(`${site.clinic.name} ${address}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 font-medium text-[var(--clinic-primary)] hover:underline"
            >
              <Navigation className="size-4" aria-hidden /> Get directions
            </a>
          </div>
        </Section>
      )}
    </>
  );
}

/** Packages B and C: a summary of each page with links to the full pages. */
function MultiPageHome({ site }: { site: SiteContext }) {
  const { theme, clinic } = site;
  const showBranches = hasPage(clinic.plan_tier, "branches");

  return (
    <>
      {theme.about && (
        <Section eyebrow="About us" title={`Welcome to ${clinic.name}`}>
          <p className="max-w-3xl text-lg leading-relaxed text-muted-foreground">{theme.about}</p>
        </Section>
      )}

      <Section
        eyebrow="Our team"
        title="Meet our doctors"
        tinted
        action={<MoreLink href={site.href("doctors")} label="All doctors" />}
      >
        <div className="grid gap-4 md:grid-cols-3">
          {theme.doctors.slice(0, 3).map((doctor) => (
            <DoctorCard
              key={doctor.id}
              doctor={doctor}
              branches={theme.branches}
              bookHref={`${site.href("book")}?doctor=${doctor.id}`}
            />
          ))}
        </div>
      </Section>

      {theme.services.length > 0 && (
        <Section eyebrow="Services" title="What we offer" action={<MoreLink href={site.href("services")} label="All services" />}>
          <ServiceList services={theme.services.slice(0, 3)} />
        </Section>
      )}

      {showBranches && (
        <Section
          eyebrow="Branches"
          title={`${theme.branches.length} branches, one patient record`}
          tinted
          action={<MoreLink href={site.href("branches")} label="All branches" />}
        >
          <div className="grid gap-4 md:grid-cols-3">
            {theme.branches.map((branch) => (
              <BranchCard
                key={branch.id}
                branch={branch}
                hours={displayHours(theme, branch.id)}
                doctors={doctorsForBranch(theme, branch.id)}
                detailHref={site.href(`branches/${branch.id}`)}
                bookHref={`${site.href("book")}?branch=${branch.id}`}
              />
            ))}
          </div>
        </Section>
      )}

      {theme.gallery.length > 0 && (
        <Section
          eyebrow="Gallery"
          title="Take a look inside"
          tinted={!showBranches}
          action={<MoreLink href={site.href("gallery")} label="Full gallery" />}
        >
          <GalleryGrid items={theme.gallery.slice(0, 5)} clinicName={site.clinic.name} />
        </Section>
      )}

      <Section eyebrow="Plan your visit" title="HMOs & discounts" tinted={showBranches}>
        <HmoList hmos={theme.hmos} />
      </Section>
    </>
  );
}

function MoreLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex items-center text-sm font-semibold text-[var(--clinic-primary)] hover:underline">
      {label} <ChevronRight className="size-4" aria-hidden />
    </Link>
  );
}
