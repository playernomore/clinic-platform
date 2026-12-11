import { Suspense } from "react";
import type { Metadata } from "next";

import { ChatHeading, ChatView } from "./chat-view";

export const metadata: Metadata = { title: "Staff chat" };

export default function ChatPage() {
  return (
    <div className="space-y-4">
      <ChatHeading />
      <Suspense fallback={<p className="text-muted-foreground">Loading chat…</p>}>
        <ChatView roomId={null} view="list" />
      </Suspense>
    </div>
  );
}
