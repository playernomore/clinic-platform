import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";

import { ReplyForm } from "@/components/support/support-forms";
import { TicketStatusBadge, TicketThread } from "@/components/support/ticket-thread";
import { Card, CardContent } from "@/components/ui/card";
import { careSupportCaller } from "@/lib/support/care-staff";
import { categoryLabel } from "@/lib/support/rules";
import { getTenantThread } from "@/lib/support/customer";
import { requireStaffContext } from "@/lib/staff/context";

import { replySupportTicketAction } from "../actions";

export const metadata: Metadata = { title: "Support request" };

export default function SupportTicketPage({ params, searchParams }: PageProps<"/app/support/[ticketId]">) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/app/support" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All requests
      </Link>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Ticket params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Ticket({
  params,
  searchParams,
}: {
  params: Promise<{ ticketId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ ticketId }, query, ctx] = await Promise.all([params, searchParams, requireStaffContext()]);
  const who = await careSupportCaller(ctx);
  if (!who) notFound();
  const thread = await getTenantThread(who.mode, who.tenant, who.requester, ticketId, who.onlyOwnTickets);
  if (!thread) notFound();
  const { ticket, messages } = thread;

  return (
    <>
      <div>
        <p className="text-sm text-muted-foreground">
          Ticket #{ticket.number} · {categoryLabel(ticket.category)}
        </p>
        <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold tracking-tight">
          {ticket.subject} <TicketStatusBadge status={ticket.status} forCustomer />
        </h1>
      </div>
      {query.sent === "1" && (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="size-4" aria-hidden /> Sent. We emailed you a copy and will reply by email and here.
        </p>
      )}
      <TicketThread messages={messages} viewer="customer" />
      <Card>
        <CardContent className="pt-6">
          <ReplyForm
            action={replySupportTicketAction}
            ticketId={ticket.id}
            placeholder={ticket.status === "closed" ? "Still need help? Write here and the ticket opens again." : "Add more details or reply…"}
          />
        </CardContent>
      </Card>
    </>
  );
}
