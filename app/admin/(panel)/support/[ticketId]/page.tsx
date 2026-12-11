import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail } from "lucide-react";

import { ReplyForm } from "@/components/support/support-forms";
import { TicketStatusBadge, TicketThread } from "@/components/support/ticket-thread";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { SUPPORT_PRODUCT_LABEL, SUPPORT_STATUSES, categoryLabel } from "@/lib/support/rules";
import { getThread } from "@/lib/support/store";

import { setTicketStatusAction, staffReplyAction } from "../actions";

export const metadata: Metadata = { title: "Ticket · VELTY Solutions Control Panel" };

export default function TicketPage({ params }: PageProps<"/admin/support/[ticketId]">) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/support" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Support inbox
      </Link>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Ticket params={params} />
      </Suspense>
    </div>
  );
}

async function Ticket({ params }: { params: Promise<{ ticketId: string }> }) {
  const [{ ticketId }, admin] = await Promise.all([params, requirePlatformAdmin()]);
  const thread = await getThread(admin.mode, ticketId);
  if (!thread) notFound();
  const { ticket, messages } = thread;
  const tenantHref = ticket.product === "care" ? `/admin/clinics/${ticket.tenant_id}` : `/admin/studios/${ticket.tenant_id}`;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">
            Ticket #{ticket.number} · {categoryLabel(ticket.category)} · opened {formatManilaDate(ticket.created_at)},{" "}
            {formatManilaTime(ticket.created_at)}
          </p>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold tracking-tight">
            {ticket.subject} <TicketStatusBadge status={ticket.status} />
          </h1>
          <p className="mt-2 text-sm">
            <Link href={tenantHref} className="font-medium hover:underline">
              {ticket.tenant_name}
            </Link>{" "}
            <span className="text-muted-foreground">
              · {SUPPORT_PRODUCT_LABEL[ticket.product]} · {ticket.requester_name ? `${ticket.requester_name}, ` : ""}
              {ticket.requester_role ?? "staff"} ·{" "}
            </span>
            <a href={`mailto:${ticket.requester_email}`} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              <Mail className="size-3.5" aria-hidden /> {ticket.requester_email}
            </a>
          </p>
        </div>
        <form action={setTicketStatusAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="ticketId" value={ticket.id} />
          {SUPPORT_STATUSES.filter((s) => s.value !== ticket.status).map((s) => (
            <Button key={s.value} type="submit" name="status" value={s.value} variant="outline" size="sm">
              {s.value === "closed" ? "Close" : s.value === "open" ? "Mark needs reply" : "Mark waiting on customer"}
            </Button>
          ))}
        </form>
      </div>

      <TicketThread messages={messages} viewer="staff" />

      <Card>
        <CardContent className="pt-6">
          <ReplyForm
            action={staffReplyAction}
            ticketId={ticket.id}
            staff
            placeholder={`Reply to ${ticket.requester_name || ticket.requester_email}. They get it by email and in their app.`}
          />
        </CardContent>
      </Card>
    </>
  );
}
