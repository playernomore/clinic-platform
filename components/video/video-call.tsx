"use client";

import dynamic from "next/dynamic";

/** The call screen needs camera, microphone and window: browser only. */
const VideoCallInner = dynamic(() => import("./video-call-inner"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted-foreground">Opening video…</p>,
});

export function VideoCall({ authToken, onLeft }: { authToken: string; onLeft?: () => void }) {
  return (
    <div className="h-[70vh] min-h-[420px] overflow-hidden rounded-lg border bg-black">
      <VideoCallInner authToken={authToken} onLeft={onLeft} />
    </div>
  );
}
