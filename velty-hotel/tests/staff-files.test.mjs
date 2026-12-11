import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanFileName, contentDisposition, sniffStaffFile } from "../server/staff-files.ts";

const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

test("staff files: photos, PDF, Office, text and CSV are accepted by content", () => {
  assert.equal(sniffStaffFile(bytes([0xff, 0xd8, 0xff, 0xe0]), "x.bin").mime, "image/jpeg");
  assert.equal(sniffStaffFile(bytes("GIF89a", [0, 0]), "a.gif").ext, "gif");
  assert.deepEqual(sniffStaffFile(bytes("%PDF-1.7\n"), "Linen.PDF"), { mime: "application/pdf", ext: "pdf", inline: false });
  assert.equal(sniffStaffFile(bytes([0x50, 0x4b, 0x03, 0x04, 1, 2]), "Roster.XLSX").ext, "xlsx");
  assert.equal(sniffStaffFile(bytes("room,status\n101,clean\n"), "rooms.csv").mime, "text/csv; charset=utf-8");
  assert.equal(sniffStaffFile(bytes("Water off 2-4pm"), "note.txt").ext, "txt");
});

test("staff files: scripts, HTML, disguised and binary files are refused", () => {
  assert.equal(sniffStaffFile(bytes("<html><script>alert(1)</script>"), "menu.html"), null);
  assert.equal(sniffStaffFile(bytes("<svg onload=alert(1)>"), "logo.svg"), null);
  assert.equal(sniffStaffFile(bytes([0x50, 0x4b, 0x03, 0x04]), "app.apk"), null, "zip that is not Office");
  assert.equal(sniffStaffFile(bytes("MZ", [0x90, 0]), "setup.txt"), null, "binary named .txt");
  assert.equal(sniffStaffFile(bytes("plain text"), "notes"), null, "text needs .txt / .csv");
  assert.equal(sniffStaffFile(new Uint8Array(), "empty.txt"), null);
});

test("staff files: names are cleaned and keep the real extension", () => {
  assert.equal(cleanFileName("C:\\Users\\desk\\Aircon 102.jpeg", "jpg"), "Aircon 102.jpg");
  assert.equal(cleanFileName('../../"evil"\u0007.pdf', "pdf"), "evil.pdf");
  assert.equal(cleanFileName("   ", "png"), "file.png");
  assert.equal(cleanFileName("x".repeat(300) + ".docx", "docx").length, 185);
});

test("staff files: Content-Disposition carries an ASCII fallback and the UTF-8 name", () => {
  assert.equal(
    contentDisposition("Ñame list.pdf", false),
    `attachment; filename="_ame list.pdf"; filename*=UTF-8''%C3%91ame%20list.pdf`,
  );
  assert.ok(contentDisposition("a.jpg", true).startsWith("inline;"));
});
