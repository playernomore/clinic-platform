import { Suspense } from "react";
import type { Metadata } from "next";

import { ProfileCard } from "@/components/settings/profile-card";

export const metadata: Metadata = { title: "My profile" };

/** 033: every staff member's own profile. */
export default function MyProfilePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">My profile</h1>
        <p className="mt-1 text-muted-foreground">Your photo and name show to your clinic team. Your contact details stay private.</p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading profile…</p>}>
        <ProfileCard who="me" />
      </Suspense>
    </div>
  );
}
