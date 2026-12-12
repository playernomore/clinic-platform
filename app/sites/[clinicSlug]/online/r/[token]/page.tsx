import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { notFound } from "next/navigation";

import { PageSkeleton } from "@/components/site/page-skeleton";
import { loadSite } from "@/lib/site";
import { getPatientRoom } from "@/lib/video/data";
import { isJoinToken } from "@/lib/video/tokens";
import { WaitingRoom } from "./waiting-room";

export const metadata: Metadata = { title: "Your video consultation", robots: { index: false, follow: false } };

export default function RoomPage({ params, searchParams }: PageProps<"/sites/[clinicSlug]/online/r/[token]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Room params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Room({
  params,
  searchParams,
}: {
  params: Promise<{ clinicSlug: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ clinicSlug, token }, query] = await Promise.all([params, searchParams]);
  const site = await loadSite(clinicSlug);
  await io();
  if (!isJoinToken(token)) notFound();
  const room = await getPatientRoom(token);
  if (!room || room.clinic.id !== site.clinic.id) notFound();

  return (
    <div className="bg-[var(--clinic-accent)]">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
        <WaitingRoom
          token={token}
          initial={room.view}
          onlineHref={site.href("online")}
          bookHref={site.href("book")}
          cancelled={query.cancelled === "1"}
        />
      </div>
    </div>
  );
}
