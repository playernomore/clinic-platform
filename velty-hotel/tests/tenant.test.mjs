import assert from "node:assert/strict";
import { test } from "node:test";

import { isValidSlug, parseRoute, resolvePropertySlug, staffPath } from "../server/tenant.ts";

test("tenant: API requests name the property with ?property= or the header, on any host", () => {
  const req = (url, headers = {}) => new Request(url, { headers });
  assert.equal(resolvePropertySlug(req("https://hotel.veltysolutions.com/api/property?property=casa-alon")), "casa-alon");
  assert.equal(resolvePropertySlug(req("https://hotel.veltysolutions.com/api/property?property=Casa-Alon")), "casa-alon");
  assert.equal(resolvePropertySlug(req("https://hotel.veltysolutions.com/api/property", { "x-velty-property": "casa-alon" })), "casa-alon");
  assert.equal(resolvePropertySlug(req("http://localhost:8788/api/property?property=demo-resort")), "demo-resort");
  assert.equal(resolvePropertySlug(req("https://hotel.veltysolutions.com/api/property")), null);
  assert.equal(resolvePropertySlug(req("https://hotel.veltysolutions.com/api/property?property=frontdesk")), null);
  assert.equal(resolvePropertySlug(req("https://hotel.veltysolutions.com/api/property?property=../x")), null);
});

test("tenant: route words and VELTY names can't be property slugs", () => {
  for (const word of ["for", "demo", "login", "frontdesk", "wifi", "api", "pricing", "hotel", "www", "veltycare"]) {
    assert.equal(isValidSlug(word), false, word);
  }
  assert.equal(isValidSlug("ola-beach-resort"), true);
  assert.equal(isValidSlug("-bad"), false);
});

test("tenant: browser paths map to screens", () => {
  assert.deepEqual(parseRoute("/"), { kind: "landing" });
  assert.deepEqual(parseRoute("/login"), { kind: "login" });
  assert.deepEqual(parseRoute("/frontdesk"), { kind: "staff", section: "frontdesk" });
  assert.deepEqual(parseRoute("/frontdesk/housekeeping"), { kind: "staff", section: "housekeeping" });
  assert.deepEqual(parseRoute("/frontdesk/billing"), { kind: "staff", section: "billing" });
  assert.deepEqual(parseRoute("/frontdesk/frontdesk"), { kind: "not_found" });
  assert.deepEqual(parseRoute("/frontdesk/nope"), { kind: "not_found" });
  assert.deepEqual(parseRoute("/ola-beach-resort"), { kind: "portal", slug: "ola-beach-resort" });
  assert.deepEqual(parseRoute("/Ola-Beach-Resort/"), { kind: "portal", slug: "ola-beach-resort" });
  assert.deepEqual(parseRoute("/ola-beach-resort/wifi"), { kind: "wifi", slug: "ola-beach-resort" });
  assert.deepEqual(parseRoute("/ola-beach-resort/other"), { kind: "not_found" });
  assert.deepEqual(parseRoute("/for/beach-resorts"), { kind: "not_found" }); // marketing phase
  assert.equal(staffPath("frontdesk"), "/frontdesk");
  assert.equal(staffPath("chat"), "/frontdesk/chat");
});
