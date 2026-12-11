import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isUuid } from "@/lib/records/rules";
import { ChatHeading, ChatView } from "../chat-view";

export const metadata: Metadata = { title: "Staff chat" };

export default function ChatRoomPage({ params }: PageProps<"/app/chat/[roomId]">) {
  return (
    <div className="space-y-4">
      <ChatHeading />
      <Suspense fallback={<p className="text-muted-foreground">Loading chat…</p>}>
        <Room params={params} />
      </Suspense>
    </div>
  );
}

async function Room({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  if (!isUuid(roomId)) notFound();
  return <ChatView roomId={roomId} view="room" />;
}
