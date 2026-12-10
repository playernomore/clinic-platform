import assert from "node:assert/strict";
import { test } from "node:test";

import { resolvePropertySlug, slugFromHost } from "../server/tenant.ts";

test("tenant: <slug>.veltysolutions.com resolves to the slug", () => {
  assert.equal(slugFromHost("casa-alon.veltysolutions.com", "veltysolutions.com"), "casa-alon");
  assert.equal(slugFromHost("Casa-Alon.VeltySolutions.com:443", "veltysolutions.com"), "casa-alon");
  assert.equal(slugFromHost("veltysolutions.com", "veltysolutions.com"), null);
  assert.equal(slugFromHost("a.b.veltysolutions.com", "veltysolutions.com"), null);
  assert.equal(slugFromHost("www.veltysolutions.com", "veltysolutions.com"), null);
  assert.equal(slugFromHost("veltycare.veltysolutions.com", "veltysolutions.com"), null);
  assert.equal(slugFromHost("casa-alon.evil.com", "veltysolutions.com"), null);
});

test("tenant: ?property= only works on dev and preview hosts", () => {
  const req = (url, host) => new Request(url, { headers: { host } });
  assert.equal(resolvePropertySlug(req("http://localhost:8788/?property=demo-resort", "localhost:8788")), "demo-resort");
  assert.equal(resolvePropertySlug(req("http://demo-resort.localhost:8788/", "demo-resort.localhost:8788")), "demo-resort");
  assert.equal(resolvePropertySlug(req("https://x.pages.dev/?property=demo-resort", "x.pages.dev")), "demo-resort");
  assert.equal(
    resolvePropertySlug(req("https://www.veltysolutions.com/?property=demo-resort", "www.veltysolutions.com")),
    null,
  );
});
