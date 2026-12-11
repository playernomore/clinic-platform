import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, MessageCircle, Phone, Plus } from "lucide-react";

import { InventoryLeads } from "@/components/admin/inventory-leads";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { LEAD_STATUSES, STATUS_TONE, isLeadStatus, listLeads } from "@/lib/admin/leads";
import { formatManilaDate, formatMobile } from "@/lib/format";
import { currentTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { LeadStatus, SalesLeadRow } from "@/types/database";

export const metadata: Metadata = { title: "Leads · VELTY Solutions Control Panel" };


const OPEN: LeadStatus[] = ["new", "contacted", "demo_scheduled", "demo_done"];

function manilaToday(now: Date): string {
  return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export default function LeadsPage({ searchParams }: PageProps<"/admin/leads">) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Leads</h1>
          <p className="mt-1 text-muted-foreground">
            Clinics that asked for a demo on the sales page, plus leads you add by hand. Only platform admins see these.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/leads/new">
            <Plus aria-hidden /> Add lead
          </Link>
        </Button>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading leads…</p>}>
        <LeadTable searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-muted-foreground">Loading VELTY Inventory requests…</p>}>
        <InventoryLeads />
      </Suspense>
    </div>
  );
}

async function LeadTable({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [query, admin] = await Promise.all([searchParams, requirePlatformAdmin()]);
  const leads = await listLeads(admin);
  const today = manilaToday(currentTime());

  const view = typeof query.view === "string" ? query.view : "open";
  const search = typeof query.q === "string" ? query.q.trim().toLowerCase() : "";
  const isDue = (lead: SalesLeadRow) =>
    !!lead.next_follow_up_on && lead.next_follow_up_on <= today && OPEN.includes(lead.status);

  const counts = Object.fromEntries(LEAD_STATUSES.map(({ value }) => [value, 0])) as Record<LeadStatus, number>;
  for (const lead of leads) counts[lead.status] += 1;
  const dueCount = leads.filter(isDue).length;

  const shown = leads.filter((lead) => {
    if (view === "open" && !OPEN.includes(lead.status)) return false;
    if (view === "due" && !isDue(lead)) return false;
    if (isLeadStatus(view) && lead.status !== view) return false;
    if (!search) return true;
    return [lead.clinic_name, lead.name, lead.city, lead.mobile, lead.email]
      .some((field) => field?.toLowerCase().includes(search));
  });

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {LEAD_STATUSES.map(({ value, label }) => (
          <FilterTile key={value} href={`/admin/leads?view=${value}`} active={view === value} label={label} value={counts[value]} />
        ))}
        <FilterTile href="/admin/leads?view=due" active={view === "due"} label="Follow-up due" value={dueCount} warn={dueCount > 0} />
      </div>

      <form className="flex flex-wrap items-center gap-2" action="/admin/leads">
        <NativeSelect name="view" defaultValue={view} className="w-auto" aria-label="Show">
          <option value="open">Open leads</option>
          <option value="all">All leads</option>
          <option value="due">Follow-up due</option>
          {LEAD_STATUSES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <Input name="q" defaultValue={search} placeholder="Search clinic, name, city or number" className="w-full max-w-xs" />
        <Button type="submit" variant="outline">
          Filter
        </Button>
      </form>

      <Card className="gap-0 py-0">
        {shown.length === 0 ? (
          <p className="p-8 text-center text-muted-foreground">No leads here yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">Clinic</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Size</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Follow-up</th>
                  <th className="px-4 py-3 font-medium">Received</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((lead) => (
                  <tr key={lead.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link href={`/admin/leads/${lead.id}`} className="font-medium hover:underline">
                        {lead.clinic_name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {[lead.specialty, lead.city].filter(Boolean).join(" · ") || "—"}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{lead.name}</p>
                      {lead.mobile && (
                        <span className="mt-0.5 flex items-center gap-2 text-xs">
                          <a href={`tel:${lead.mobile}`} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                            <Phone className="size-3" aria-hidden /> {formatMobile(lead.mobile)}
                          </a>
                          <a
                            href={`viber://chat?number=%2B63${lead.mobile.slice(1)}`}
                            className="inline-flex items-center gap-1 text-violet-700 hover:underline"
                          >
                            <MessageCircle className="size-3" aria-hidden /> Viber
                          </a>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {lead.doctors != null ? `${lead.doctors} dr` : "—"}
                      {lead.branches != null ? ` · ${lead.branches} br` : ""}
                      {lead.interested_tier && <p className="text-xs">Package {lead.interested_tier}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_TONE[lead.status])}>
                        {LEAD_STATUSES.find((s) => s.value === lead.status)?.label}
                      </span>
                      {lead.source === "manual" && <p className="mt-1 text-xs text-muted-foreground">Added by hand</p>}
                      {lead.source === "trial" && <p className="mt-1 text-xs font-medium text-sky-700">Free trial sign-up</p>}
                    </td>
                    <td className="px-4 py-3">
                      {lead.next_follow_up_on ? (
                        <span className={cn("inline-flex items-center gap-1", isDue(lead) && "font-medium text-amber-700")}>
                          <CalendarClock className="size-3.5" aria-hidden />
                          {formatManilaDate(`${lead.next_follow_up_on}T00:00:00+08:00`)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{formatManilaDate(lead.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function FilterTile({
  href,
  active,
  label,
  value,
  warn,
}: {
  href: string;
  active: boolean;
  label: string;
  value: number;
  warn?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "rounded-xl border bg-background p-3 transition-colors hover:border-primary/40",
        active && "border-primary ring-1 ring-primary",
      )}
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-bold tabular-nums", warn && "text-amber-700")}>{value}</p>
      {warn && <Badge variant="secondary" className="mt-1">Call today</Badge>}
    </Link>
  );
}
