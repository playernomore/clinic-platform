import assert from "node:assert/strict";
import { test } from "node:test";

import { audienceLabel, canRemove, chatTitle, dayLabel, fileBadge, formatBytes, groupByDay, isPreviewableImage } from "../src/lib/chat.ts";

test("chat: DM title is the other person's name", () => {
  const names = new Map([["a", "Ana"], ["b", "Ben"]]);
  assert.equal(chatTitle({ kind: "direct", name: null, dm_user_ids: ["a", "b"] }, "a", names), "Ben");
  assert.equal(chatTitle({ kind: "direct", name: null, dm_user_ids: ["a", "z"] }, "a", names), "Former staff");
  assert.equal(chatTitle({ kind: "channel", name: "Housekeeping", dm_user_ids: null }, "a", names), "Housekeeping");
});

test("chat: channel audience reads in role order", () => {
  assert.equal(audienceLabel(null), "Everyone");
  assert.equal(audienceLabel(["frontdesk", "owner", "manager"]), "Owner, Manager, Front desk");
});

test("chat: day labels and grouping use Manila time", () => {
  const now = new Date("2026-12-11T02:00:00Z"); // 10:00 Manila
  assert.equal(dayLabel("2026-12-10T17:30:00Z", now), "Today", "01:30 Manila on the 11th");
  assert.equal(dayLabel("2026-12-10T15:30:00Z", now), "Yesterday", "23:30 Manila on the 10th");
  const groups = groupByDay([
    { created_at: "2026-12-10T15:30:00Z" },
    { created_at: "2026-12-10T17:30:00Z" },
    { created_at: "2026-12-11T01:00:00Z" },
  ]);
  assert.deepEqual(groups.map((g) => [g.day, g.items.length]), [["2026-12-10", 1], ["2026-12-11", 2]]);
});

test("chat: file helpers", () => {
  assert.equal(formatBytes(900), "900 B");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(fileBadge("application/pdf"), "PDF");
  assert.equal(fileBadge("text/csv; charset=utf-8"), "XLS");
  assert.ok(isPreviewableImage("image/png"));
  assert.ok(!isPreviewableImage("image/heic"));
});

test("chat: only the author, managers and owners remove", () => {
  assert.ok(canRemove("me", "me", "housekeeping"));
  assert.ok(canRemove("x", "me", "manager"));
  assert.ok(!canRemove("x", "me", "frontdesk"));
  assert.ok(!canRemove(null, "me", "housekeeping"));
});
