"use server";

import { isQueueStatus, type QueueItem } from "@/lib/queue/rules";
import { isUuid } from "@/lib/records/rules";
import { getStaffContext } from "@/lib/staff/context";
import { addWalkIn, listTodayQueue, setQueueStatus, type MutationResult } from "@/lib/staff/data";
import { currentTime } from "@/lib/time";

export async function loadQueue(): Promise<{ items: QueueItem[]; serverTime: string } | null> {
  const ctx = await getStaffContext();
  if (!ctx) return null;
  const now = currentTime();
  return { items: await listTodayQueue(ctx, now), serverTime: now.toISOString() };
}

export async function changeQueueStatus(appointmentId: string, status: string): Promise<MutationResult> {
  if (!isUuid(appointmentId) || !isQueueStatus(status)) return { ok: false, reason: "not_found" };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, reason: "not_found" };
  return setQueueStatus(ctx, appointmentId, status, currentTime());
}

export type WalkInState =
  | { status: "idle" }
  | { status: "error"; reason: string }
  | { status: "added"; queueNumber: number | null; name: string; at: number };

function text(formData: FormData, key: string, max = 120): string | null {
  const value = formData.get(key);
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim().slice(0, max);
  return trimmed || null;
}

export async function addWalkInAction(_prev: WalkInState, formData: FormData): Promise<WalkInState> {
  const ctx = await getStaffContext();
  if (!ctx) return { status: "error", reason: "not_found" };

  const fullName = text(formData, "fullName") ?? "";
  if (fullName.length < 2) return { status: "error", reason: "invalid_name" };

  let mobile = text(formData, "mobile", 20)?.replace(/\D/g, "") ?? null;
  if (mobile?.startsWith("639") && mobile.length === 12) mobile = `0${mobile.slice(2)}`;
  if (mobile && !/^09\d{9}$/.test(mobile)) return { status: "error", reason: "invalid_mobile" };

  const birthDate = text(formData, "birthDate", 10);
  if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return { status: "error", reason: "invalid_birth_date" };

  const result = await addWalkIn(
    ctx,
    {
      fullName,
      mobile: mobile || null,
      birthDate,
      branch: text(formData, "branch"),
      doctor: text(formData, "doctor"),
      hmo: text(formData, "hmo"),
    },
    currentTime(),
  );
  if (!result.ok) return { status: "error", reason: result.reason };
  return { status: "added", queueNumber: result.queueNumber ?? null, name: fullName, at: currentTime().getTime() };
}
