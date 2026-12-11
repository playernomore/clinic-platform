import assert from "node:assert/strict";
import { test } from "node:test";

import { verifyTurnstile } from "../server/turnstile.ts";

const fakeFetch = (success, seen = {}) => async (url, init) => {
  seen.url = url;
  seen.response = init.body.get("response");
  seen.remoteip = init.body.get("remoteip");
  return new Response(JSON.stringify({ success }));
};

test("Turnstile: valid token passes and is sent with the visitor IP", async () => {
  const seen = {};
  const r = await verifyTurnstile({ token: "tok", secret: "s", host: "casa.veltysolutions.com", remoteIp: "1.2.3.4", fetcher: fakeFetch(true, seen) });
  assert.deepEqual(r, { ok: true });
  assert.equal(seen.response, "tok");
  assert.equal(seen.remoteip, "1.2.3.4");
});

test("Turnstile: failed or missing token is refused", async () => {
  assert.equal((await verifyTurnstile({ token: "bad", secret: "s", host: "x", fetcher: fakeFetch(false) })).ok, false);
  assert.equal((await verifyTurnstile({ token: null, secret: "s", host: "x", fetcher: fakeFetch(true) })).ok, false);
});

test("Turnstile: no secret is allowed only on dev hosts", async () => {
  assert.equal((await verifyTurnstile({ token: null, secret: undefined, host: "localhost:8788" })).ok, true);
  assert.equal((await verifyTurnstile({ token: null, secret: undefined, host: "abc.velty-hotel.pages.dev" })).ok, true);
  const prod = await verifyTurnstile({ token: null, secret: undefined, host: "casa.veltysolutions.com" });
  assert.equal(prod.ok, false);
  assert.equal(prod.ok === false && prod.status, 503);
});
