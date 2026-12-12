import "server-only";

import { cache } from "react";

import { anonClient } from "@/lib/booking/store";
import { parsePublicVideoInfo, type PublicVideoInfo } from "./rules";

/**
 * 035: the clinic's "Doctors online now" list for the public site (anon key,
 * public_video_doctors()). In the in-memory demo, video consults are shown as
 * off: there is no payment or video provider there.
 */
export const getPublicVideoInfo = cache(async (slug: string): Promise<PublicVideoInfo> => {
  const client = anonClient();
  if (!client) return { available: false };
  const { data, error } = await client.rpc("public_video_doctors", { p_slug: slug });
  if (error) {
    console.error("public_video_doctors failed:", error.message);
    return { available: false };
  }
  return parsePublicVideoInfo(data);
});
