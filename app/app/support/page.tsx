import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, LifeBuoy, Mail } from "lucide-react";

import { NewTicketForm } from "@/components/support/support-forms";
import { TicketStatusBadge } from "@/components/support/ticket-thread";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { careSupportCaller } from "@/lib/support/care-staff";
import { SUPPORT_ADDRESS } from "@/lib/support/email";
import { categoryLabel } from "@/lib/support/rules";
import { listTenantTickets } from "@/lib/support/customer";
import { requireStaffContext } from "@/lib/staff/context";

import { createSupportTicketAction } from "./actions";

export const metadata: Metadata = { title: "Support" };

export default function SupportPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <LifeBuoy className="size-7" aria-hidden /> Support
        </h1>
        <p className="mt-1 text-muted-foreground">
          Ask the VELTY team a question or tell us what is not working. A real person replies, usually within one business
          day, by email and on this page.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Support />
      </Suspense>
    </div>
  );
}

async function Support() {
  const ctx = await requireStaffContext();
  const who = await careSupportCaller(ctx);
  if (!who) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Sign in again to contact support, or email <a className="underline" href={`mailto:${SUPPORT_ADDRESS}`}>{SUPPORT_ADDRESS}</a>.
        </CardContent>
      </Card>
    );
  }
  const tickets = await listTenantTickets(who.mode, who.tenant, who.requester, who.onlyOwnTickets);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>New request</CardTitle>
          <CardDescription className="flex flex-wrap gap-x-4 gap-y-1">
            <a
              href={`https://veltysolutions.com/help/${ctx.role === "owner" ? "clinic-owner" : "clinic-staff"}/`}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
            >
              <BookOpen className="size-3.5" aria-hidden /> Check the guide first
            </a>
            <a href={`mailto:${SUPPORT_ADDRESS}`} className="inline-flex items-center gap-1 underline-offset-4 hover:underline">
              <Mail className="size-3.5" aria-hidden /> or email {SUPPORT_ADDRESS}
            </a>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <NewTicketForm action={createSupportTicketAction} emailHint={who.requester.email} />
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{who.onlyOwnTickets ? "Your requests" : "Your clinic's requests"}</h2>
        {tickets.length === 0 ? (
          <p className="text-sm text-muted-foreground">No requests yet.</p>
        ) : (
          <Card className="gap-0 py-0">
            <ul className="divide-y">
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <Link href={`/app/support/${ticket.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/40">
                    <span className="w-16 text-xs text-muted-foreground tabular-nums">#{ticket.number}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{ticket.subject}</span>
                      <span className="text-xs text-muted-foreground">
                        {categoryLabel(ticket.category)}
                        {!who.onlyOwnTickets && ticket.requester_name ? ` · ${ticket.requester_name}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatManilaDate(ticket.last_message_at)}, {formatManilaTime(ticket.last_message_at)}
                    </span>
                    <TicketStatusBadge status={ticket.status} forCustomer />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </>
  );
}
