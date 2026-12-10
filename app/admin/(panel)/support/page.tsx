import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { TicketStatusBadge } from "@/components/support/ticket-thread";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { supportInbox } from "@/lib/support/email";
import { SUPPORT_PRODUCT_LABEL, SUPPORT_STATUSES, categoryLabel, isSupportProduct, isSupportStatus } from "@/lib/support/rules";
import { listAllTickets } from "@/lib/support/store";
import { cn } from "@/lib/utils";
import type { SupportStatus } from "@/types/database";

export const metadata: Metadata = { title: "Support · VELTY Solutions Control Panel" };

export default function SupportInboxPage({ searchParams }: PageProps<"/admin/support">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Support</h1>
        <p className="mt-1 text-muted-foreground">
          Tickets from the Clinic App and the Photo Studio App. Customers see your replies in their app and by email.
          Copies of new tickets go to {supportInbox()}.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading tickets…</p>}>
        <Inbox searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Inbox({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [query, admin] = await Promise.all([searchParams, requirePlatformAdmin()]);
  const tickets = await listAllTickets(admin.mode);

  const view = typeof query.view === "string" && (isSupportStatus(query.view) || query.view === "all") ? query.view : "open";
  const product = typeof query.product === "string" && isSupportProduct(query.product) ? query.product : "";
  const search = typeof query.q === "string" ? query.q.trim().toLowerCase() : "";

  const counts = { open: 0, waiting: 0, closed: 0 } as Record<SupportStatus, number>;
  for (const ticket of tickets) counts[ticket.status] += 1;

  const shown = tickets.filter((ticket) => {
    if (view !== "all" && ticket.status !== view) return false;
    if (product && ticket.product !== product) return false;
    if (!search) return true;
    return [ticket.subject, ticket.tenant_name, ticket.requester_email, ticket.requester_name, `#${ticket.number}`].some((field) =>
      field?.toLowerCase().includes(search),
    );
  });

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SUPPORT_STATUSES.map(({ value, label }) => (
          <Tile key={value} href={`/admin/support?view=${value}`} active={view === value} label={label} value={counts[value]} warn={value === "open" && counts.open > 0} />
        ))}
        <Tile href="/admin/support?view=all" active={view === "all"} label="All tickets" value={tickets.length} />
      </div>

      <form className="flex flex-wrap items-center gap-2" action="/admin/support">
        <input type="hidden" name="view" value={view} />
        <NativeSelect name="product" defaultValue={product} className="w-auto" aria-label="App">
          <option value="">All apps</option>
          {Object.entries(SUPPORT_PRODUCT_LABEL).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <Input name="q" defaultValue={search} placeholder="Search subject, customer, email or #number" className="w-full max-w-xs" />
        <Button type="submit" variant="outline">
          Filter
        </Button>
      </form>

      <Card className="gap-0 py-0">
        {shown.length === 0 ? (
          <p className="p-8 text-center text-muted-foreground">
            {view === "open" ? "No tickets need a reply. Nice." : "No tickets here."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">Ticket</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Last message</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((ticket) => (
                  <tr key={ticket.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link href={`/admin/support/${ticket.id}`} className="font-medium hover:underline">
                        {ticket.subject}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        #{ticket.number} · {categoryLabel(ticket.category)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{ticket.tenant_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {SUPPORT_PRODUCT_LABEL[ticket.product]} · {ticket.requester_name || ticket.requester_email}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <TicketStatusBadge status={ticket.status} />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {formatManilaDate(ticket.last_message_at)}, {formatManilaTime(ticket.last_message_at)}
                    </td>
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

function Tile({ href, active, label, value, warn }: { href: string; active: boolean; label: string; value: number; warn?: boolean }) {
  return (
    <Link
      href={href}
      className={cn(
        "rounded-xl border bg-background px-4 py-3 transition-colors hover:bg-muted/40",
        active && "border-primary ring-1 ring-primary",
      )}
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-bold tabular-nums", warn && "text-amber-700")}>{value}</p>
    </Link>
  );
}
