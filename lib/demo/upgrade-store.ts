import "server-only";

import type { ClinicAddonRow, ClinicUpgradeRequestRow, ClinicUpgradeRow, Json } from "@/types/database";
import { demoClinicById, demoMembers, demoUpdateClinic } from "@/lib/demo/clinic-registry";
import { demoLogSmsTopUp } from "@/lib/demo/sms-ledger-store";
import { demoLogAudit, demoUsedBytes } from "@/lib/demo/staff-store";
import { SMS_CREDITS_PER_PACK, STORAGE_ADDON_BYTES, UPGRADE_CATALOG, type UpgradeCode } from "@/lib/plans";

/**
 * In-memory twin of apply_clinic_upgrade(), remove_clinic_addon() and
 * request_clinic_upgrade() (014) for demo mode. Same rules, same error codes.
 */

type Store = {
  addons: Map<string, ClinicAddonRow>;
  upgrades: ClinicUpgradeRow[];
  requests: ClinicUpgradeRequestRow[];
};

const KEY = "__veltyDemoUpgradeStore";
const holder = globalThis as unknown as Record<string, Store | undefined>;

function store(): Store {
  holder[KEY] ??= { addons: new Map(), upgrades: [], requests: [] };
  return holder[KEY];
}

export class DemoUpgradeError extends Error {}

const FLAGS = {
  addon_dispensary: "has_dispensary",
  addon_custom_templates: "has_custom_templates",
  addon_audit_logs: "has_audit_logs",
  addon_staff_chat: "has_staff_chat",
  addon_reports: "reports_addon_enabled",
  addon_billing: "billing_addon_enabled",
  addon_online_payments: "has_online_payments",
} as const;

function isFlag(code: UpgradeCode): code is keyof typeof FLAGS {
  return code in FLAGS;
}

export function demoClinicAddons(clinicId: string): ClinicAddonRow[] {
  return [...store().addons.values()].filter((row) => row.clinic_id === clinicId);
}

export function demoAddonQuantity(clinicId: string, code: UpgradeCode): number {
  return store().addons.get(`${clinicId}:${code}`)?.quantity ?? 0;
}

export function demoClinicUpgrades(clinicId: string): ClinicUpgradeRow[] {
  return store().upgrades.filter((row) => row.clinic_id === clinicId).sort((a, b) => b.applied_at.localeCompare(a.applied_at));
}

export function demoUpgradeRequests(clinicId: string | null): ClinicUpgradeRequestRow[] {
  return store()
    .requests.filter((row) => clinicId === null || row.clinic_id === clinicId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function demoApplyUpgrade(
  clinicId: string,
  code: UpgradeCode,
  quantity: number,
  actor: string | null,
  now: Date,
  invoiceItemId: string | null = null,
): ClinicUpgradeRow {
  const s = store();
  if (invoiceItemId) {
    const existing = s.upgrades.find((row) => row.invoice_item_id === invoiceItemId);
    if (existing) return existing;
  }
  const item = UPGRADE_CATALOG[code];
  if (!item) throw new DemoUpgradeError("unknown_code");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw new DemoUpgradeError("invalid_quantity");
  const clinic = demoClinicById(clinicId);
  if (!clinic) throw new DemoUpgradeError("not_found");

  const qty = isFlag(code) ? 1 : quantity;
  let details: Record<string, Json> = {};
  if (isFlag(code)) {
    details = { already_active: clinic[FLAGS[code]] };
    demoUpdateClinic(clinicId, { [FLAGS[code]]: true });
  } else if (code === "addon_sms_500") {
    const balance = clinic.sms_credits_balance + SMS_CREDITS_PER_PACK * qty;
    demoUpdateClinic(clinicId, { sms_credits_balance: balance });
    demoLogSmsTopUp(clinicId, SMS_CREDITS_PER_PACK * qty, balance, now);
    details = { credits: SMS_CREDITS_PER_PACK * qty, balance_after: balance };
  } else if (code === "addon_extra_doctor") {
    const next = Math.min(clinic.max_doctors + qty, 999);
    demoUpdateClinic(clinicId, { max_doctors: next });
    details = { max_doctors: next };
  } else if (code === "addon_extra_branch") {
    const next = Math.min(clinic.max_branches + qty, 999);
    demoUpdateClinic(clinicId, { max_branches: next });
    details = { max_branches: next };
  } else if (code === "addon_storage_25gb") {
    const next = clinic.storage_quota_bytes + STORAGE_ADDON_BYTES * qty;
    demoUpdateClinic(clinicId, { storage_quota_bytes: next });
    details = { storage_quota_bytes: next };
  }

  const at = now.toISOString();
  if (item.billingType === "recurring") {
    const key = `${clinicId}:${code}`;
    const current = s.addons.get(key);
    s.addons.set(key, {
      clinic_id: clinicId,
      code,
      quantity: isFlag(code) ? 1 : (current?.quantity ?? 0) + qty,
      monthly_price_php: item.pricePhp,
      started_at: current?.started_at ?? at,
      updated_at: at,
    });
  }
  const upgrade: ClinicUpgradeRow = {
    id: crypto.randomUUID(),
    clinic_id: clinicId,
    code,
    action: "applied",
    quantity: qty,
    billing_type: item.billingType,
    amount_php: item.pricePhp * qty,
    invoice_item_id: invoiceItemId,
    details,
    applied_by: actor,
    applied_at: at,
  };
  s.upgrades.push(upgrade);
  for (const request of s.requests) {
    if (request.clinic_id === clinicId && request.code === code && request.status === "open") {
      request.status = "applied";
      request.resolved_at = at;
    }
  }
  demoLogAudit(clinicId, "admin.upgrade_applied", "clinic_upgrades", upgrade.id, { code, quantity: qty, ...details }, now);
  return upgrade;
}

export function demoRemoveAddon(clinicId: string, code: UpgradeCode, quantity: number, actor: string | null, now: Date): ClinicUpgradeRow {
  const s = store();
  const clinic = demoClinicById(clinicId);
  if (!clinic) throw new DemoUpgradeError("not_found");
  const key = `${clinicId}:${code}`;
  const addon = s.addons.get(key);
  if (!addon || addon.quantity < 1) throw new DemoUpgradeError("not_active");
  const qty = isFlag(code) ? 1 : quantity;
  if (!Number.isInteger(qty) || qty < 1 || qty > addon.quantity) throw new DemoUpgradeError("invalid_quantity");

  if (isFlag(code)) {
    demoUpdateClinic(clinicId, { [FLAGS[code]]: false });
  } else if (code === "addon_extra_doctor") {
    const doctors = demoMembers(clinicId).filter((member) => member.is_active && member.role === "doctor").length;
    if (doctors > clinic.max_doctors - qty) throw new DemoUpgradeError("seats_in_use");
    demoUpdateClinic(clinicId, { max_doctors: Math.max(clinic.max_doctors - qty, 1) });
  } else if (code === "addon_extra_branch") {
    demoUpdateClinic(clinicId, { max_branches: Math.max(clinic.max_branches - qty, 1) });
  } else if (code === "addon_storage_25gb") {
    if (demoUsedBytes(clinicId, now) > clinic.storage_quota_bytes - STORAGE_ADDON_BYTES * qty) {
      throw new DemoUpgradeError("storage_in_use");
    }
    demoUpdateClinic(clinicId, { storage_quota_bytes: clinic.storage_quota_bytes - STORAGE_ADDON_BYTES * qty });
  } else {
    throw new DemoUpgradeError("not_active");
  }

  if (addon.quantity - qty === 0) s.addons.delete(key);
  else s.addons.set(key, { ...addon, quantity: addon.quantity - qty, updated_at: now.toISOString() });

  const upgrade: ClinicUpgradeRow = {
    id: crypto.randomUUID(),
    clinic_id: clinicId,
    code,
    action: "removed",
    quantity: qty,
    billing_type: "recurring",
    amount_php: 0,
    invoice_item_id: null,
    details: {},
    applied_by: actor,
    applied_at: now.toISOString(),
  };
  s.upgrades.push(upgrade);
  demoLogAudit(clinicId, "admin.addon_removed", "clinic_upgrades", upgrade.id, { code, quantity: qty }, now);
  return upgrade;
}

export function demoRequestUpgrade(
  clinicId: string,
  code: UpgradeCode,
  quantity: number,
  note: string | null,
  actor: string,
  now: Date,
): ClinicUpgradeRequestRow {
  const s = store();
  const open = s.requests.find((row) => row.clinic_id === clinicId && row.code === code && row.status === "open");
  const at = now.toISOString();
  const request: ClinicUpgradeRequestRow = open
    ? Object.assign(open, { quantity, note, requested_by: actor, created_at: at })
    : {
        id: crypto.randomUUID(),
        clinic_id: clinicId,
        code,
        quantity,
        note,
        status: "open",
        requested_by: actor,
        created_at: at,
        resolved_at: null,
      };
  if (!open) s.requests.push(request);
  demoLogAudit(clinicId, "clinic.upgrade_requested", "clinic_upgrade_requests", request.id, { code, quantity }, now);
  return request;
}

export function demoDeclineRequest(requestId: string, now: Date): ClinicUpgradeRequestRow | null {
  const request = store().requests.find((row) => row.id === requestId && row.status === "open");
  if (!request) return null;
  request.status = "declined";
  request.resolved_at = now.toISOString();
  return request;
}
