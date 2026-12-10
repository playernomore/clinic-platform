import { Card } from "@/components/ui/card";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { SUPPORT_STATUS_TONE, statusLabel } from "@/lib/support/rules";
import { cn } from "@/lib/utils";
import type { SupportMessageRow, SupportStatus } from "@/types/database";

/** Messages of one support ticket, oldest first (clinic app and Control Panel). */
export function TicketThread({
  messages,
  viewer,
}: {
  messages: SupportMessageRow[];
  /** Whose side is reading: their own messages sit on the right. */
  viewer: "customer" | "staff";
}) {
  return (
    <ol className="space-y-3">
      {messages.map((message) => {
        const mine = message.author === viewer;
        const who =
          message.author === "staff"
            ? viewer === "staff"
              ? message.author_name || message.author_email || "VELTY team"
              : "VELTY Support"
            : message.author_name || message.author_email || "Customer";
        return (
          <li key={message.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
            <Card
              className={cn(
                "max-w-[42rem] gap-1 px-4 py-3",
                message.author === "staff" ? "border-sky-200 bg-sky-50/60" : "bg-background",
              )}
            >
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{who}</span> · {formatManilaDate(message.created_at)},{" "}
                {formatManilaTime(message.created_at)}
              </p>
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.body}</p>
            </Card>
          </li>
        );
      })}
    </ol>
  );
}

export function TicketStatusBadge({ status, forCustomer = false }: { status: SupportStatus; forCustomer?: boolean }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", SUPPORT_STATUS_TONE[status])}>
      {statusLabel(status, forCustomer)}
    </span>
  );
}
