import { notFound } from "next/navigation";
import { Lock, MessagesSquare, Paperclip, UserRound } from "lucide-react";

import { ChatApp } from "@/components/chat/chat-app";
import { UpgradeModal } from "@/components/upgrades/upgrade-modal";
import { Card, CardContent } from "@/components/ui/card";
import { chatEnabled, getChatOverview, listMessages, maxChatFileBytes } from "@/lib/chat/data";
import { UPGRADE_CATALOG } from "@/lib/plans";
import { requireStaffContext } from "@/lib/staff/context";
import { getUsage } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";
import { getClinicUpgradeState } from "@/lib/upgrades/clinic";

/** Server side of /app/chat and /app/chat/[roomId]: the add-on gate, then the live chat. */
export async function ChatView({ roomId, view }: { roomId: string | null; view: "list" | "room" }) {
  const ctx = await requireStaffContext();
  if (!chatEnabled(ctx)) return <LockedChat owner={ctx.role === "owner"} requested={await isRequested(ctx)} />;

  const now = currentTime();
  const [overview, usage] = await Promise.all([getChatOverview(ctx, now), getUsage(ctx, now)]);
  const activeRoomId = roomId ?? overview.generalId;
  const thread = await listMessages(ctx, activeRoomId, { people: overview.people }, now);
  if (!thread) notFound();

  return (
    <ChatApp
      clinicId={ctx.clinic.id}
      mode={ctx.mode}
      roomId={activeRoomId}
      view={view}
      isOwner={ctx.role === "owner"}
      initialOverview={overview}
      initialThread={thread}
      maxBytes={maxChatFileBytes(ctx)}
      usedBytes={usage.used}
      quotaBytes={usage.quota}
    />
  );
}

async function isRequested(ctx: Awaited<ReturnType<typeof requireStaffContext>>): Promise<boolean> {
  if (ctx.role !== "owner") return false;
  return (await getClinicUpgradeState(ctx)).openRequests.some((row) => row.code === "addon_staff_chat");
}

function LockedChat({ owner, requested }: { owner: boolean; requested: boolean }) {
  const item = UPGRADE_CATALOG.addon_staff_chat;
  const points = [
    { icon: MessagesSquare, text: "A General room for the whole team, plus private 1-to-1 messages." },
    { icon: Paperclip, text: "Share lab results, images, Word and Excel files (up to 25 MB), then file them into a patient chart." },
    { icon: UserRound, text: "Tag a patient on a message so nobody has to type full names." },
    { icon: Lock, text: "Private to your clinic. Direct messages stay between the two people, and file access is in the audit log." },
  ];
  return (
    <Card className="mx-auto max-w-2xl">
      <CardContent className="space-y-5 pt-6">
        <div>
          <p className="text-sm font-medium text-primary">{item.priceLabel} · included in Package B and C</p>
          <h2 className="text-xl font-semibold">{item.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Stop passing notes and using personal Messenger for clinic work. Keep front desk, doctors and the owner in one
            private place.
          </p>
        </div>
        <ul className="space-y-3">
          {points.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-3 text-sm">
              <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
        <UpgradeModal code="addon_staff_chat" canRequest={owner} requested={requested} label={requested ? "Requested" : "Add Staff Chat"} />
      </CardContent>
    </Card>
  );
}

export function ChatHeading() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Staff chat</h1>
      <p className="mt-1 hidden text-muted-foreground sm:block">Private messages and files for your clinic team.</p>
    </div>
  );
}
