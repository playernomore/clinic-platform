import "server-only";

/**
 * Demo twin of the private clinic-branding bucket (015): Rx logos and doctor
 * signatures, in memory per server instance.
 */

const KEY = "__veltyDemoBranding";
const holder = globalThis as unknown as Record<string, Map<string, { bytes: Uint8Array; mime: string }> | undefined>;

function files() {
  holder[KEY] ??= new Map();
  return holder[KEY];
}

export function demoPutBranding(path: string, bytes: Uint8Array, mime: string) {
  files().set(path, { bytes, mime });
}

export function demoGetBranding(path: string) {
  return files().get(path) ?? null;
}
