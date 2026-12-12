import { Suspense } from "react";
import Link from "next/link";

import { chatEnabled, getUnreadTotal } from "@/lib/chat/data";
import { hasDispensary } from "@/lib/dispensary/data";
import { AppNav, AppNavFallback } from "@/components/staff/app-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getPlatformAdmin } from "@/lib/admin/auth";
import { controlPanelHref } from "@/lib/control-panel";
import { LOW_SMS_CREDITS, smsCreditState } from "@/lib/notify/sms-credits-rules";
import { getStaffContext } from "@/lib/staff/context";
import { TrialBanner } from "@/components/trial/trial-banner";
import { currentTime } from "@/lib/time";
import { trialInfo } from "@/lib/trial";
import { formatManilaDay, subscriptionState } from "@/lib/subscription/rules";
import { PresenceToggle } from "@/components/video/presence-toggle";
import { hasVideoConsult } from "@/lib/plans";
import { getMyPresence, videoEnabled } from "@/lib/video/data";

export default function ClinicAppLayout({ children }: LayoutProps<"/app">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 sm:px-6 sm:py-3">
          <Link href="/app" className="order-1 font-bold">
            VELTY Care
          </Link>
          <div className="order-3 w-full sm:order-2 sm:w-auto">
            <Suspense fallback={<AppNavFallback />}>
              <RoleNav />
            </Suspense>
          </div>
          <div className="order-2 ml-auto flex items-center gap-3 sm:order-3">
            <Suspense fallback={null}>
              <VideoPresence />
            </Suspense>
            <Suspense fallback={null}>
              <AdminLink />
            </Suspense>
            <Suspense fallback={null}>
              <ActiveClinic />
            </Suspense>
            <Suspense fallback={null}>
              <AddonsLink />
            </Suspense>
            <Suspense fallback={null}>
              <HelpLink />
            </Suspense>
            <Button asChild variant="ghost" size="sm">
              <Link href="/app/support">Support</Link>
            </Button>
            <form action="/auth/signout" method="post">
              <Button type="submit" variant="ghost" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <Suspense fallback={null}>
        <SuspendedBanner />
      </Suspense>
      <Suspense fallback={null}>
        <FreeTrialBanner />
      </Suspense>
      <Suspense fallback={null}>
        <RenewalBanner />
      </Suspense>
      <Suspense fallback={null}>
        <LowSmsCreditsBanner />
      </Suspense>
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-32 sm:px-6 sm:pt-8">{children}</div>
    </div>
  );
}

async function ActiveClinic() {
  const ctx = await getStaffContext();
  if (!ctx) return null;
  return (
    <span className="hidden items-center gap-2 text-sm text-muted-foreground sm:flex">
      {ctx.mode === "demo" && <Badge variant="secondary">Demo data</Badge>}
      <span className="max-w-56 truncate">{ctx.clinic.name}</span>
    </span>
  );
}

async function RoleNav() {
  const ctx = await getStaffContext();
  // 027: staff chat. Owners without it see the link too (it opens the add-on preview).
  const chat = !ctx
    ? null
    : chatEnabled(ctx)
      ? { clinicId: ctx.clinic.id, mode: ctx.mode, unread: await getUnreadTotal(ctx, currentTime()) }
      : ctx.role === "owner"
        ? { clinicId: ctx.clinic.id, mode: ctx.mode, unread: 0, locked: true }
        : null;
  return (
    <AppNav
      owner={ctx?.role === "owner"}
      clinician={ctx?.role === "owner" || ctx?.role === "doctor"}
      dispensary={ctx ? hasDispensary(ctx) : false}
      video={!!ctx && (hasVideoConsult(ctx.clinic) || ctx.role === "owner")}
      chat={chat}
    />
  );
}

/** 035: a doctor's Go online switch, once the clinic has video consults switched on. */
async function VideoPresence() {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role === "secretary" || !(await videoEnabled(ctx))) return null;
  const me = await getMyPresence(ctx, currentTime());
  if (me.blocked === "not_clinician") return null;
  return <PresenceToggle initial={me.status} blocked={me.blocked} />;
}

async function AdminLink() {
  const admin = await getPlatformAdmin();
  if (!admin) return null;
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={controlPanelHref("/admin")}>Control Panel</Link>
    </Button>
  );
}

/** Suspended clinics keep working here; only the public website and online booking are off. */
async function SuspendedBanner() {
  const ctx = await getStaffContext();
  if (ctx?.clinic.status !== "suspended") return null;
  return (
    <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
      Your clinic website and online booking are paused. The queue, charts and patient exports still work.{" "}
      {ctx.role === "owner" ? (
        <Link href="/app/subscription" className="font-medium underline underline-offset-4">
          Pay to reactivate
        </Link>
      ) : (
        "Ask the clinic owner to renew the subscription."
      )}
    </div>
  );
}

/** 021: days left on the free trial, or what still works once it has ended. */
async function FreeTrialBanner() {
  const ctx = await getStaffContext();
  if (!ctx) return null;
  const info = trialInfo(ctx.clinic, currentTime());
  if (info.state === "none") return null;
  return <TrialBanner info={info} tier={ctx.clinic.plan_tier} />;
}

/** 024: paid period ending soon (owner) or ended and in its 7-day grace (everyone). */
async function RenewalBanner() {
  const ctx = await getStaffContext();
  if (!ctx) return null;
  const s = subscriptionState(ctx.clinic, currentTime());
  const owner = ctx.role === "owner";
  if (s.state === "overdue") {
    return (
      <div role="status" className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-900">
        <strong className="font-semibold">Your subscription ended on {formatManilaDay(s.paidUntil)}.</strong> Website and
        booking pause on {formatManilaDay(s.suspendsAt)} unless it is renewed.{" "}
        {owner ? (
          <Link href="/app/subscription" className="font-medium underline underline-offset-4">
            Renew now
          </Link>
        ) : (
          "Please tell the clinic owner."
        )}
      </div>
    );
  }
  if (s.state === "active" && s.renewSoon && owner) {
    return (
      <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
        Your subscription is paid until {formatManilaDay(s.paidUntil)}.{" "}
        <Link href="/app/subscription" className="font-medium underline underline-offset-4">
          Renew now
        </Link>
      </div>
    );
  }
  return null;
}

/** 019: tells the owner before SMS confirmations and reminders stop. */
async function LowSmsCreditsBanner() {
  const ctx = await getStaffContext();
  if (ctx?.role !== "owner" || smsCreditState(ctx.clinic.sms_credits_balance) !== "low") return null;
  return (
    <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
      Only {ctx.clinic.sms_credits_balance} SMS credits left (under {LOW_SMS_CREDITS}). SMS confirmations and reminders stop
      at zero.{" "}
      <Link href="/app/settings/addons#sms-credits" className="font-medium underline underline-offset-4">
        Top up
      </Link>
    </div>
  );
}

/** 032: owners reach add-ons and their subscription from the header, beside Help and Support. */
async function AddonsLink() {
  const ctx = await getStaffContext();
  if (ctx?.role !== "owner") return null;
  return (
    <Button asChild variant="ghost" size="sm">
      <Link href="/app/settings/addons">Add-ons</Link>
    </Button>
  );
}

/** Opens the owner or staff guide on veltysolutions.com/help in a new tab. */
async function HelpLink() {
  const ctx = await getStaffContext();
  const guide = ctx?.role === "owner" ? "clinic-owner" : "clinic-staff";
  return (
    <Button asChild variant="ghost" size="sm">
      <a href={`https://veltysolutions.com/help/${guide}/`} target="_blank" rel="noopener">
        Help
      </a>
    </Button>
  );
}
