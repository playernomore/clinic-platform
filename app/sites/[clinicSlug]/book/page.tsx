import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { Lock } from "lucide-react";

import { PageSkeleton } from "@/components/site/page-skeleton";
import { datesForBranch, resolveSelection } from "@/lib/booking/booking";
import { isDemoBooking } from "@/lib/booking/store";
import { smsCreditBalance } from "@/lib/notify/credits";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { loadSite } from "@/lib/site";
import { currentTime } from "@/lib/time";
import { BookingForm, type BookingFormProps } from "./booking-form";

export const metadata: Metadata = { title: "Book an appointment" };

export default function BookPage({ params, searchParams }: PageProps<"/sites/[clinicSlug]/book">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Booking params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function firstString(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

async function Booking({
  params,
  searchParams,
}: {
  params: Promise<{ clinicSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ clinicSlug }, query] = await Promise.all([params, searchParams]);
  const site = await loadSite(clinicSlug, "book");
  const { theme, clinic } = site;

  // Deep links from doctor and branch cards: ?branch=makati&doctor=grace-tan
  const preset = resolveSelection(site, firstString(query.branch), firstString(query.doctor));

  await io();
  const now = currentTime();
  const branchKeys = theme.branches.length ? theme.branches.map((branch) => branch.id) : [""];
  const datesByBranch = Object.fromEntries(
    await Promise.all(
      branchKeys.map(async (id) => [id, await datesForBranch(site, theme.branches.find((b) => b.id === id) ?? null, now)] as const),
    ),
  );

  const props: BookingFormProps = {
    slug: clinic.slug,
    clinicName: clinic.name,
    homeHref: site.href("home"),
    manageBase: site.href("m"),
    branches: theme.branches.map(({ id, name, address }) => ({ id, name, address })),
    doctors: theme.doctors.map(({ id, name, title, branches }) => ({ id, name, title, branches })),
    hmos: theme.hmos,
    datesByBranch,
    // A doctor link implies the branch when that doctor works at only one.
    initialBranchId:
      preset.branch?.id ?? (preset.doctor?.branches.length === 1 ? preset.doctor.branches[0] : null),
    initialDoctorId: preset.doctor?.id ?? null,
    demo: isDemoBooking(),
    turnstileSiteKey: turnstileSiteKey(),
    smsConfirmations: (await smsCreditBalance(clinic.id)) > 0,
  };

  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Book an appointment</h1>
        <p className="mt-1 text-muted-foreground">
          {clinic.name}
          {theme.specialty ? ` · ${theme.specialty}` : ""}
        </p>
        <div className="mt-6">
          <BookingForm {...props} />
        </div>
        <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Your details are used only to schedule and prepare for your visit, are shared only with your clinic, and
          are protected under the Data Privacy Act of 2012 (RA 10173).
        </p>
      </div>
    </div>
  );
}
