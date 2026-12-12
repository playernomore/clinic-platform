import { useCallback, useEffect, useState, type FormEvent } from "react";

import { amountDue, PACKAGES, packageFor, type Cycle, type Tier } from "../../server/packages";
import { StaffNav } from "../components/StaffNav";
import type { StaffContext } from "../components/StaffGate";
import { apiUrl, rpcMessage, type Entitlements } from "../lib/api";
import { formatPeso } from "../lib/pricing";

type Proof = {
  id: string; tier: Tier; billing_cycle: Cycle; amount_php: number; method: string; reference: string | null;
  status: "pending" | "approved" | "rejected"; review_note: string | null; created_at: string;
};
type BillingData = {
  entitlements: Entitlements & { billing_cycle: Cycle; paid_until: string | null; max_properties: number; storage_bytes: number };
  usage: { rooms: number; desk_seats: number; properties: number; storage_bytes: number };
  proofs: Proof[];
};

const STATUS_TEXT: Record<Entitlements["status"], string> = {
  trial: "Free trial", active: "Active", grace: "Payment overdue (grace period)", suspended: "Suspended: renew to keep booking",
};
const METHODS = [
  { value: "gcash", label: "GCash" }, { value: "qr_ph", label: "QR Ph (any bank / e-wallet)" },
  { value: "maya", label: "Maya" }, { value: "bank", label: "Bank transfer" },
];

/**
 * /frontdesk/billing (owner only): package, usage against its limits, and
 * payment proofs for VELTY Admin. Sending a proof never changes the package
 * here; VELTY Admin checks it and extends the subscription.
 */
export function Billing(ctx: StaffContext) {
  const { supabase, session, property, role } = ctx;
  const [data, setData] = useState<BillingData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchBilling = useCallback(async (): Promise<BillingData | { error: string }> => {
    const { data, error } = await supabase.rpc("my_billing", { p_property_id: property.id });
    return error ? { error: rpcMessage(error) } : (data as BillingData);
  }, [supabase, property.id]);
  const apply = useCallback((r: BillingData | { error: string }) => {
    if ("error" in r) setError(r.error);
    else setData(r);
  }, []);
  const load = useCallback(async () => apply(await fetchBilling()), [apply, fetchBilling]);

  useEffect(() => {
    if (role !== "owner") return;
    let active = true;
    fetchBilling().then((r) => active && apply(r));
    return () => {
      active = false;
    };
  }, [role, fetchBilling, apply]);

  return (
    <div className="min-h-screen bg-stone-50">
      <StaffNav ctx={ctx} current="billing" />
      <main className="mx-auto max-w-3xl space-y-6 p-4">
        {role !== "owner" && <p className="rounded-lg bg-white p-4 text-sm ring-1 ring-stone-200">Only the owner can see billing.</p>}
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {data && <Summary data={data} />}
        {data && <ProofForm token={session.access_token} slug={property.slug} current={data.entitlements} onSent={load} />}
        {data && data.proofs.length > 0 && <ProofList proofs={data.proofs} />}
      </main>
    </div>
  );
}

function Summary({ data }: { data: BillingData }) {
  const e = data.entitlements;
  const pkg = packageFor(e.tier);
  const gb = (b: number) => (b / 1073741824).toFixed(b < 1073741824 ? 2 : 1);
  return (
    <section className="rounded-xl bg-white p-4 ring-1 ring-stone-200">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{pkg.name} · {e.billing_cycle === "annual" ? "yearly" : "monthly"}</h2>
        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${e.status === "active" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
          {STATUS_TEXT[e.status]}
        </span>
      </div>
      {e.paid_until && <p className="mt-1 text-sm text-stone-600">Paid until {new Date(e.paid_until).toLocaleDateString("en-PH", { dateStyle: "long" })}</p>}
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <Usage label="Rooms" used={data.usage.rooms} max={e.max_rooms} />
        <Usage label="Front-desk seats" used={data.usage.desk_seats} max={e.max_desk_seats} />
        <Usage label="Properties" used={data.usage.properties} max={e.max_properties} />
        <div><dt className="text-stone-500">Storage</dt><dd className="font-semibold">{gb(data.usage.storage_bytes)} of {gb(e.storage_bytes)} GB</dd></div>
      </dl>
      <p className="mt-4 text-xs text-stone-500">
        Included: {[e.ical_sync && "OTA iCal sync", e.dot_reports && "DOT reports", e.lgu_reports && "LGU reports",
          e.folio_dine_sync && "VELTY Dine folio sync", e.drive_backup !== "none" && `Google Drive backup (${e.drive_backup})`]
          .filter(Boolean).join(" · ") || "core front desk"}
      </p>
    </section>
  );
}

function Usage({ label, used, max }: { label: string; used: number; max: number | null }) {
  return (
    <div>
      <dt className="text-stone-500">{label}</dt>
      <dd className={`font-semibold ${max !== null && used >= max ? "text-amber-800" : ""}`}>{used} of {max ?? "unlimited"}</dd>
    </div>
  );
}

function ProofForm({ token, slug, current, onSent }: { token: string; slug: string; current: BillingData["entitlements"]; onSent: () => Promise<void> }) {
  const [tier, setTier] = useState<Tier>(current.tier);
  const [cycle, setCycle] = useState<Cycle>(current.billing_cycle);
  const [amount, setAmount] = useState(String(amountDue(current.tier, current.billing_cycle)));
  const [method, setMethod] = useState("gcash");
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function pick(nextTier: Tier, nextCycle: Cycle) {
    setTier(nextTier);
    setCycle(nextCycle);
    setAmount(String(amountDue(nextTier, nextCycle)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMessage(null);
    const body = new FormData();
    body.set("tier", tier);
    body.set("cycle", cycle);
    body.set("amount", amount);
    body.set("method", method);
    body.set("reference", reference);
    body.set("file", file);
    const res = await fetch(apiUrl("/api/billing/proof", slug), { method: "POST", headers: { authorization: `Bearer ${token}` }, body });
    setBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage({ ok: false, text: data.error ?? "Couldn't send the proof." });
      return;
    }
    setFile(null);
    setReference("");
    setMessage({ ok: true, text: "Sent. VELTY will check it and extend your subscription, usually within one business day." });
    await onSent();
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-stone-200">
      <h2 className="font-semibold">Send a payment proof</h2>
      <p className="text-xs text-stone-500">Pay VELTY Solutions using the details on your invoice, then upload the screenshot here.</p>
      <div className="grid grid-cols-2 gap-2">
        <select className="input" value={tier} onChange={(e) => pick(e.target.value as Tier, cycle)} aria-label="Package">
          {PACKAGES.map((p) => <option key={p.tier} value={p.tier}>{p.name}</option>)}
        </select>
        <select className="input" value={cycle} onChange={(e) => pick(tier, e.target.value as Cycle)} aria-label="Billing cycle">
          <option value="monthly">Monthly · {formatPeso(amountDue(tier, "monthly"))}</option>
          <option value="annual">Yearly · {formatPeso(amountDue(tier, "annual"))}</option>
        </select>
        <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount paid" />
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Payment method">
          {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </div>
      <input className="input" placeholder="Reference number (optional)" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
      <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Payment screenshot" />
      {message && <p className={`text-sm ${message.ok ? "text-emerald-800" : "text-red-700"}`}>{message.text}</p>}
      <button className="btn-primary w-full" disabled={busy || !file || !(Number(amount) > 0)}>{busy ? "Sending…" : "Send proof to VELTY"}</button>
    </form>
  );
}

function ProofList({ proofs }: { proofs: Proof[] }) {
  return (
    <section className="rounded-xl bg-white p-4 ring-1 ring-stone-200">
      <h2 className="font-semibold">Recent proofs</h2>
      <ul className="mt-2 divide-y divide-stone-100 text-sm">
        {proofs.map((p) => (
          <li key={p.id} className="flex justify-between gap-2 py-2">
            <span>{new Date(p.created_at).toLocaleDateString("en-PH")} · Package {p.tier} {p.billing_cycle} · {formatPeso(p.amount_php)}</span>
            <span className={p.status === "approved" ? "text-emerald-700" : p.status === "rejected" ? "text-red-700" : "text-amber-800"}>
              {p.status === "pending" ? "Checking" : p.status === "approved" ? "Approved" : `Rejected${p.review_note ? `: ${p.review_note}` : ""}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
