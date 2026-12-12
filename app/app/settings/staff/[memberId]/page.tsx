import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { ProfileCard } from "@/components/settings/profile-card";

export const metadata: Metadata = { title: "Staff profile" };

/** 033: the owner edits a staff member's profile. */
export default function StaffProfilePage({ params }: PageProps<"/app/settings/staff/[memberId]">) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/app/settings/staff" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" aria-hidden /> Staff
        </Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Staff profile</h1>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading profile…</p>}>
        <MemberProfile params={params} />
      </Suspense>
    </div>
  );
}

async function MemberProfile({ params }: { params: PageProps<"/app/settings/staff/[memberId]">["params"] }) {
  const { memberId } = await params;
  return <ProfileCard who={memberId} />;
}
