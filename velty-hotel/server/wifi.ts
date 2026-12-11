/** Guest WiFi helpers shared by the Pages Functions (pure, unit-tested). */

export type RouterLogin = {
  username: string;
  password: string;
  room_number: string | null;
  valid_until: string;
  devices: number;
};

/** What a guest may set as their own WiFi password (same rule as the database). */
export const WIFI_PASSWORD_RULE = /^[A-Za-z0-9!@#$%*._-]{8,32}$/;

const SAFE_USERNAME = /^[a-z0-9]{1,32}$/;

/** Quotes a value for a RouterOS script: escapes \, " and $ (variable expansion). */
function ros(value: string): string {
  return `"${value.replace(/[\\"$]/g, (c) => `\\${c}`).replace(/[\r\n]/g, "")}"`;
}

/**
 * A RouterOS 7 script that makes the hotspot's VELTY users match `logins`.
 * The router runs it every minute (see README, "Guest WiFi"): it adds new
 * guests, updates changed passwords (signing out devices on the old one),
 * and removes and signs out anyone who checked out. Only users whose comment
 * starts with "velty" are touched, so the owner's own users stay.
 */
export function buildMikrotikScript(logins: RouterLogin[], profile = "velty-guest", devices = 3): string {
  const rows = logins.filter((l) => SAFE_USERNAME.test(l.username) && WIFI_PASSWORD_RULE.test(l.password));
  const U = "/ip hotspot user";
  const A = "/ip hotspot active";
  const P = "/ip hotspot user profile";
  const lines: string[] = [
    "# VELTY Hotel guest WiFi sync. Generated; do not edit.",
    `:if ([:len [${P} find where name=${ros(profile)}]] = 0) do={ ${P} add name=${ros(profile)} }`,
    `${P} set [${P} find where name=${ros(profile)}] shared-users=${Math.max(1, Math.min(10, Math.trunc(devices)))}`,
    "{",
    `  :local keep {${rows.map((l) => ros(l.username)).join(";")}}`,
    `  :foreach u in=[${U} find where comment~"^velty"] do={`,
    `    :local n [${U} get $u name]`,
    "    :local k false",
    "    :foreach x in=$keep do={ :if ($x = $n) do={ :set k true } }",
    `    :if (!$k) do={ ${U} remove $u; ${A} remove [${A} find where user=$n] }`,
    "  }",
    "}",
  ];
  for (const l of rows) {
    const name = ros(l.username);
    const pass = ros(l.password);
    const comment = ros(`velty room ${l.room_number ?? "?"}`.replace(/[^A-Za-z0-9 ._-]/g, ""));
    lines.push(
      "{",
      `  :local id [${U} find where name=${name}]`,
      `  :if ([:len $id] = 0) do={ ${U} add name=${name} password=${pass} profile=${ros(profile)} comment=${comment} } else={`,
      `    :if ([${U} get $id password] != ${pass}) do={ ${U} set $id password=${pass}; ${A} remove [${A} find where user=${name}] }`,
      `    ${U} set $id comment=${comment} profile=${ros(profile)}`,
      "  }",
      "}",
    );
  }
  return `${lines.join("\n")}\n`;
}

/** The router key from `Authorization: Bearer vhr_...`. */
export function routerKey(request: Request): string | null {
  const key = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  return key && /^vhr_[0-9a-f]{48}$/.test(key) ? key : null;
}
