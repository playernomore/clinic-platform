import assert from "node:assert/strict";
import { test } from "node:test";

import { WIFI_PASSWORD_RULE, buildMikrotikScript, routerKey } from "../server/wifi.ts";

const login = (over = {}) => ({ username: "santos", password: "k7m4p9tx", room_number: "101", valid_until: "2026-12-12T06:00:00Z", devices: 3, ...over });

test("MikroTik script: adds, updates and prunes VELTY users only", () => {
  const rsc = buildMikrotikScript([login(), login({ username: "delacruz", password: "pa$$w0rd", room_number: "Villa A" })], "velty-guest", 4);
  assert.match(rsc, /shared-users=4/);
  assert.match(rsc, /:local keep \{"santos";"delacruz"\}/);
  assert.match(rsc, /find where comment~"\^velty"/);
  assert.match(rsc, /\/ip hotspot user add name="santos" password="k7m4p9tx" profile="velty-guest" comment="velty room 101"/);
  // $ must not expand as a RouterOS variable.
  assert.ok(rsc.includes('password="pa\\$\\$w0rd"'));
  assert.ok(rsc.includes('comment="velty room Villa A"'));
});

test("MikroTik script: empty list removes every VELTY user", () => {
  const rsc = buildMikrotikScript([]);
  assert.match(rsc, /:local keep \{\}/);
  assert.doesNotMatch(rsc, /user add name=/);
});

test("MikroTik script: drops rows that could break out of a string", () => {
  const rsc = buildMikrotikScript([login({ username: 'x";/system reset' }), login({ password: 'ab"cdefgh' })]);
  assert.doesNotMatch(rsc, /system reset/);
  assert.doesNotMatch(rsc, /ab"cd/);
});

test("password rule and router key parsing", () => {
  assert.ok(WIFI_PASSWORD_RULE.test("beach-2026"));
  assert.ok(!WIFI_PASSWORD_RULE.test("short"));
  assert.ok(!WIFI_PASSWORD_RULE.test("has space here"));
  const key = `vhr_${"a".repeat(48)}`;
  assert.equal(routerKey(new Request("https://x.test", { headers: { authorization: `Bearer ${key}` } })), key);
  assert.equal(routerKey(new Request("https://x.test", { headers: { authorization: "Bearer nope" } })), null);
});

test("QR helpers: SVG output and escaped WiFi join string", async () => {
  const { qrSvg, wifiJoinString } = await import("../src/lib/wifi.ts");
  assert.match(qrSvg("https://casa-alon.veltysolutions.com/wifi?t=abc"), /^<svg[\s\S]*<\/svg>$/);
  assert.equal(wifiJoinString("CasaAlon-Guest"), "WIFI:T:nopass;S:CasaAlon-Guest;;");
  assert.equal(wifiJoinString(String.raw`A;B,C:D"E\F`), String.raw`WIFI:T:nopass;S:A\;B\,C\:D\"E\\F;;`);
});
