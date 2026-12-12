"use client";

import { useEffect } from "react";
import { RealtimeKitProvider, useRealtimeKitClient } from "@cloudflare/realtimekit-react";
import { RtkMeeting } from "@cloudflare/realtimekit-react-ui";

/**
 * 035: the RealtimeKit call screen (camera/mic check first, then the call).
 * Loaded only in the browser (see video-call.tsx). Nothing is recorded.
 */
export default function VideoCallInner({ authToken, onLeft }: { authToken: string; onLeft?: () => void }) {
  const [meeting, initMeeting] = useRealtimeKitClient();

  useEffect(() => {
    void initMeeting({ authToken, defaults: { audio: true, video: true } });
  }, [authToken, initMeeting]);

  useEffect(() => {
    if (!meeting || !onLeft) return;
    const handler = () => onLeft();
    meeting.self.on("roomLeft", handler);
    return () => {
      meeting.self.off("roomLeft", handler);
    };
  }, [meeting, onLeft]);

  return (
    <RealtimeKitProvider value={meeting} fallback={<p className="p-6 text-sm text-muted-foreground">Connecting…</p>}>
      <RtkMeeting mode="fill" meeting={meeting} showSetupScreen />
    </RealtimeKitProvider>
  );
}
