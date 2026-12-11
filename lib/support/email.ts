import "server-only";

import { CONTROL_PANEL_URL } from "@/lib/control-panel";
import { sendEmail } from "@/lib/notify/email";
import { renderEmail, type EmailContent } from "@/lib/subscription/email-template";
import type { SupportMessageRow, SupportTicketRow } from "@/types/database";

import { SUPPORT_PRODUCT_LABEL, categoryLabel } from "./rules";

/**
 * Support emails (025), sent with Resend. Failures are logged and never block
 * a ticket: the ticket and its messages are always saved first.
 *
 * Env (all optional):
 *   SUPPORT_INBOX_EMAIL  where new tickets and customer replies go (default support@veltysolutions.com)
 *   SUPPORT_EMAIL_FROM   sender, e.g. "VELTY Support <support@veltysolutions.com>"
 *                        (default: that address when the billing/booking sender is on veltysolutions.com)
 *   VELTYSTUDIO_APP_URL  links in Studio customers' emails (default https://veltystudio.veltysolutions.com)
 *   VELTY_ERP_APP_URL    links in Business Management App emails (default https://business.veltysolutions.com)
 */

export const SUPPORT_ADDRESS = "support@veltysolutions.com";

export function supportInbox(): string {
  return process.env.SUPPORT_INBOX_EMAIL?.trim() || SUPPORT_ADDRESS;
}

function supportFrom(): string | null {
  if (process.env.SUPPORT_EMAIL_FROM) return process.env.SUPPORT_EMAIL_FROM;
  const fallback = process.env.BILLING_EMAIL_FROM || process.env.BOOKING_EMAIL_FROM || null;
  if (fallback && /@veltysolutions\.com>?\s*$/i.test(fallback)) return `VELTY Support <${SUPPORT_ADDRESS}>`;
  return fallback;
}

/** Where the customer reads the ticket in their own app. */
export function customerTicketUrl(ticket: Pick<SupportTicketRow, "id" | "product">): string {
  if (ticket.product === "erp") {
    // A single-page app with hash routes.
    const erp = process.env.VELTY_ERP_APP_URL || "https://business.veltysolutions.com";
    return `${erp.replace(/\/+$/, "")}/#/settings/support/${ticket.id}`;
  }
  const base =
    ticket.product === "studio"
      ? process.env.VELTYSTUDIO_APP_URL || "https://veltystudio.veltysolutions.com"
      : process.env.NEXT_PUBLIC_SITE_URL || "https://veltycare.veltysolutions.com";
  return `${base.replace(/\/+$/, "")}/app/support/${ticket.id}`;
}

function panelTicketUrl(ticket: Pick<SupportTicketRow, "id">): string {
  return `${CONTROL_PANEL_URL}/admin/support/${ticket.id}`;
}

function tag(ticket: SupportTicketRow): string {
  return `[Ticket #${ticket.number}]`;
}

const CUSTOMER_FOOTER = "You get this email because you contacted VELTY Solutions support.";
const TEAM_FOOTER = "Sent by the VELTY Solutions Control Panel.";

async function send(to: string, content: EmailContent, replyTo: string | null): Promise<void> {
  const from = supportFrom();
  if (!from || !process.env.RESEND_API_KEY) return;
  const { subject, html, text } = renderEmail(content);
  const result = await sendEmail({ to, subject, html, text, from, replyTo });
  if (result.status !== "sent") console.error(`support email failed (${result.errorCode ?? "unknown"})`);
}

/** New ticket: the VELTY team's inbox, plus a receipt to the customer. */
export async function emailNewTicket(ticket: SupportTicketRow, message: SupportMessageRow): Promise<void> {
  const who = [ticket.requester_name, ticket.requester_email].filter(Boolean).join(" · ");
  await Promise.all([
    send(
      supportInbox(),
      {
        subject: `${tag(ticket)} ${SUPPORT_PRODUCT_LABEL[ticket.product]} · ${ticket.tenant_name}: ${ticket.subject}`,
        eyebrow: `New ticket #${ticket.number}`,
        heading: ticket.subject,
        blocks: [
          {
            kind: "rows",
            rows: [
              ["App", SUPPORT_PRODUCT_LABEL[ticket.product]],
              ["Customer", ticket.tenant_name],
              ["From", who],
              ["Type", categoryLabel(ticket.category)],
            ],
          },
          { kind: "quote", text: message.body },
          { kind: "button", label: "Reply in the Control Panel", href: panelTicketUrl(ticket) },
          { kind: "note", text: "Reply in the Control Panel so the customer sees the answer in their app too." },
        ],
        contactEmail: SUPPORT_ADDRESS,
        footer: TEAM_FOOTER,
      },
      ticket.requester_email,
    ),
    send(
      ticket.requester_email,
      {
        subject: `${tag(ticket)} We got your message: ${ticket.subject}`,
        eyebrow: `Ticket #${ticket.number}`,
        heading: "We got your message",
        blocks: [
          { kind: "p", text: `Thank you for contacting VELTY Solutions support. A real person will reply, usually within one business day. You will get an email when we do, and the answer also shows under Support in your ${SUPPORT_PRODUCT_LABEL[ticket.product]}.` },
          { kind: "quote", text: message.body },
          { kind: "button", label: "View your ticket", href: customerTicketUrl(ticket) },
        ],
        contactEmail: SUPPORT_ADDRESS,
        footer: CUSTOMER_FOOTER,
      },
      supportInbox(),
    ),
  ]);
}

/** The customer added a message: tell the VELTY team. */
export async function emailCustomerReply(ticket: SupportTicketRow, message: SupportMessageRow): Promise<void> {
  await send(
    supportInbox(),
    {
      subject: `${tag(ticket)} New reply from ${ticket.tenant_name}: ${ticket.subject}`,
      eyebrow: `Ticket #${ticket.number} · ${SUPPORT_PRODUCT_LABEL[ticket.product]}`,
      heading: `${message.author_name || message.author_email || ticket.tenant_name} replied`,
      blocks: [
        { kind: "quote", text: message.body },
        { kind: "button", label: "Reply in the Control Panel", href: panelTicketUrl(ticket) },
      ],
      contactEmail: SUPPORT_ADDRESS,
      footer: TEAM_FOOTER,
    },
    message.author_email || ticket.requester_email,
  );
}

/** The VELTY team answered: email the customer. */
export async function emailStaffReply(ticket: SupportTicketRow, message: SupportMessageRow, closed: boolean): Promise<void> {
  await send(
    ticket.requester_email,
    {
      subject: `Re: ${tag(ticket)} ${ticket.subject}`,
      eyebrow: `Ticket #${ticket.number}`,
      heading: closed ? "We answered and closed your ticket" : "We answered your ticket",
      blocks: [
        { kind: "quote", text: message.body },
        { kind: "button", label: closed ? "View the ticket" : "View and reply", href: customerTicketUrl(ticket) },
        {
          kind: "note",
          text: closed
            ? "Need more help? Reply in the app and the ticket opens again."
            : "Reply in the app, or reply to this email. Replying in the app keeps everything in one place.",
        },
      ],
      contactEmail: SUPPORT_ADDRESS,
      footer: CUSTOMER_FOOTER,
    },
    supportInbox(),
  );
}
