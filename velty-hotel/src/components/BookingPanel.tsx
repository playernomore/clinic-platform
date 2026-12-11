import { useCallback, useEffect, useState, type FormEvent } from "react";

import { apiUrl, rpcMessage, type Booking, type FolioCharge } from "../lib/api";
import { formatDay, manilaToday } from "../lib/dates";
import { formatPeso, round2 } from "../lib/pricing";
import { STATUS_STYLE } from "../lib/status";
import { bookingAckLines, folioSlipLines, type FolioSummary, type SlipWidth } from "../print/folioText";
import { printSlip } from "../print/printSlip";
import { ScPwdCalculator } from "./ScPwdCalculator";
import { WifiCard } from "./WifiCard";
import type { StaffContext } from "./StaffGate";

const SOURCE_LABEL: Record<Booking["source"], string> = {
  direct_web: "Direct (website)",
  walk_in: "Walk-in",
  fb_viber: "Facebook / Viber",
  airbnb_ical: "Airbnb",
  agoda_ical: "Agoda",
  bookingcom_ical: "Booking.com",
  other_ical: "Other channel (iCal)",
};

const CHARGE_TYPES: Array<{ value: FolioCharge["charge_type"]; label: string }> = [
  { value: "extra_pax", label: "Extra person" },
  { value: "minibar", label: "Minibar" },
  { value: "restaurant", label: "Restaurant" },
  { value: "damage_deposit", label: "Damage deposit" },
  { value: "other", label: "Other" },
];

/** Folio for one booking: Verify Deposit, Check-In, Add Room Charge, SC/PWD, Check-Out. */
export function BookingPanel({ ctx, booking, roomNumber, roomTypeName, onClose, onChanged }: {
  ctx: StaffContext;
  booking: Booking;
  roomNumber: string;
  roomTypeName: string;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const { supabase, session, property } = ctx;
  const [charges, setCharges] = useState<FolioCharge[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);

  const fetchCharges = useCallback(async () => {
    const { data } = await supabase.from("folio_charges").select("*").eq("booking_id", booking.id).order("created_at");
    return (data ?? []) as FolioCharge[];
  }, [supabase, booking.id]);
  const loadCharges = useCallback(async () => setCharges(await fetchCharges()), [fetchCharges]);

  useEffect(() => {
    fetchCharges().then(setCharges);
  }, [fetchCharges]);

  useEffect(() => () => {
    if (receiptUrl) URL.revokeObjectURL(receiptUrl);
  }, [receiptUrl]);

  const net = Number(booking.net_total ?? booking.gross_room_total ?? 0);
  const extras = round2(charges.reduce((s, c) => s + Number(c.amount), 0));
  const balance = round2(net + extras - Number(booking.amount_paid));
  const depositDue = round2((net * property.deposit_percent) / 100);

  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) {
      setError(rpcMessage(error));
      return false;
    }
    await onChanged();
    await loadCharges();
    return true;
  }

  async function openPrivateFile(key: string | null): Promise<string | null> {
    if (!key) return null;
    setError(null);
    const res = await fetch(apiUrl(`/api/files?key=${encodeURIComponent(key)}`), {
      headers: { authorization: `Bearer ${session.access_token}` },
    });
    if (!res.ok) {
      setError("Couldn't open the file.");
      return null;
    }
    return URL.createObjectURL(await res.blob());
  }

  async function viewReceipt() {
    const url = await openPrivateFile(booking.deposit_receipt_r2_key);
    if (url) setReceiptUrl(url);
  }

  const status = STATUS_STYLE[booking.status];
  const canCheckIn = booking.status === "confirmed" && booking.check_in_date <= manilaToday();

  return (
    <div className="sticky top-4 space-y-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-xs text-stone-500">{booking.booking_code}</p>
          <h2 className="text-lg font-bold">{booking.guest_name}</h2>
          <span className={`mt-1 inline-block rounded px-2 py-0.5 text-xs font-semibold ring-1 ${status.bar}`}>{status.label}</span>
        </div>
        <button className="text-stone-400 hover:text-stone-700" onClick={onClose} aria-label="Close">✕</button>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-stone-500">Room</dt><dd>{roomNumber} · {roomTypeName}</dd>
        <dt className="text-stone-500">Stay</dt>
        <dd>{formatDay(booking.check_in_date)} → {formatDay(booking.check_out_date)}</dd>
        <dt className="text-stone-500">Guests</dt><dd>{booking.adults} adult{booking.adults === 1 ? "" : "s"}, {booking.children} {booking.children === 1 ? "child" : "children"}</dd>
        <dt className="text-stone-500">Source</dt><dd>{SOURCE_LABEL[booking.source]}</dd>
        {booking.guest_phone && (<><dt className="text-stone-500">Mobile</dt><dd>{booking.guest_phone}</dd></>)}
        {booking.guest_nationality && (<><dt className="text-stone-500">Nationality</dt><dd>{booking.guest_nationality}</dd></>)}
      </dl>

      <div className="rounded-lg bg-stone-50 p-3 text-sm">
        <Row label="Room total" value={booking.gross_room_total} />
        {Number(booking.vat_exempt_deduction) > 0 && <Row label="Less VAT exemption (SC/PWD)" value={-Number(booking.vat_exempt_deduction)} />}
        {Number(booking.sc_pwd_discount) > 0 && <Row label="Less 20% SC/PWD discount" value={-Number(booking.sc_pwd_discount)} />}
        {charges.map((c) => <Row key={c.id} label={c.description} value={c.amount} />)}
        <Row label="Paid" value={-Number(booking.amount_paid)} />
        <div className="mt-1 border-t border-stone-200 pt-1"><Row label="Balance" value={balance} bold /></div>
      </div>

      {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{error}</p>}

      {booking.status === "pending_deposit" && (
        <VerifyDeposit busy={busy} hasReceipt={!!booking.deposit_receipt_r2_key} defaultAmount={depositDue}
          onView={viewReceipt} onVerify={(amount) => run("verify_deposit", { p_booking_id: booking.id, p_amount_paid: amount })} />
      )}
      {receiptUrl && (
        <a href={receiptUrl} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- root repo lint; this is a Vite app */}
          <img src={receiptUrl} alt="Deposit screenshot" className="max-h-80 w-full rounded-lg object-contain ring-1 ring-stone-200" />
        </a>
      )}

      {booking.status === "confirmed" && (
        <button className="btn-primary w-full" disabled={busy || !canCheckIn} onClick={() => run("check_in_booking", { p_booking_id: booking.id })}>
          {canCheckIn ? "Check-In" : `Check-in opens ${formatDay(booking.check_in_date)}`}
        </button>
      )}

      {booking.status === "checked_in" && ctx.role !== "housekeeping" && (
        <WifiCard ctx={ctx} booking={booking} roomNumber={roomNumber} />
      )}

      {(booking.status === "confirmed" || booking.status === "checked_in") && (
        <AddCharge busy={busy} onAdd={(description, amount, type) =>
          run("add_folio_charge", { p_booking_id: booking.id, p_description: description, p_amount: amount, p_charge_type: type })} />
      )}

      {["pending_deposit", "confirmed", "checked_in"].includes(booking.status) && Number(booking.gross_room_total) > 0 && (
        <ScPwdCalculator booking={booking} vatRegistered={property.is_vat_registered} busy={busy}
          supabase={supabase}
          onApply={(count, entries) => run("apply_sc_pwd_discount", { p_booking_id: booking.id, p_sc_pwd_count: count, p_ids: entries })} />
      )}

      {booking.status === "checked_in" && (
        <CheckOut busy={busy} balance={balance} onCheckOut={(payment, method, reference, birRef) => run("check_out_booking", {
          p_booking_id: booking.id, p_payment: payment, p_method: method, p_reference: reference || null, p_bir_invoice_ref: birRef,
        })} />
      )}

      {booking.status !== "cancelled" && ctx.role !== "housekeeping" && (
        <PrintSlips supabase={supabase} bookingId={booking.id} settled={booking.status === "checked_out"} onError={setError} />
      )}

      {(booking.status === "pending_deposit" || booking.status === "confirmed") && (
        <button className="btn-danger w-full" disabled={busy}
          onClick={() => window.confirm(`Cancel ${booking.booking_code}?`) && run("cancel_booking", { p_booking_id: booking.id })}>
          Cancel booking
        </button>
      )}
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: number | string | null; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${bold ? "font-bold" : ""}`}>
      <span className="truncate text-stone-600">{label}</span>
      <span className="tabular-nums">{formatPeso(value)}</span>
    </div>
  );
}

function VerifyDeposit({ busy, hasReceipt, defaultAmount, onView, onVerify }: {
  busy: boolean; hasReceipt: boolean; defaultAmount: number; onView: () => void; onVerify: (amount: number) => void;
}) {
  const [amount, setAmount] = useState(String(defaultAmount));
  return (
    <div className="space-y-2 rounded-lg bg-amber-50 p-3">
      <p className="text-sm font-semibold text-amber-900">Deposit screenshot</p>
      {hasReceipt ? <button className="btn-secondary w-full" onClick={onView}>View screenshot</button>
        : <p className="text-xs text-amber-800">No screenshot uploaded.</p>}
      <label className="label" htmlFor="dep-amount">Amount received</label>
      <input id="dep-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <button className="btn-primary w-full" disabled={busy || !(Number(amount) > 0)} onClick={() => onVerify(Number(amount))}>
        Verify Deposit
      </button>
    </div>
  );
}

function AddCharge({ busy, onAdd }: { busy: boolean; onAdd: (description: string, amount: number, type: FolioCharge["charge_type"]) => Promise<boolean> }) {
  const [type, setType] = useState<FolioCharge["charge_type"]>("minibar");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const label = description.trim() || CHARGE_TYPES.find((c) => c.value === type)!.label;
    if (await onAdd(label, Number(amount), type)) {
      setDescription("");
      setAmount("");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg ring-1 ring-stone-200 p-3">
      <p className="text-sm font-semibold">Add Room Charge</p>
      <div className="grid grid-cols-2 gap-2">
        <select className="input" value={type} onChange={(e) => setType(e.target.value as FolioCharge["charge_type"])} aria-label="Charge type">
          {CHARGE_TYPES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <input className="input" inputMode="decimal" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" required />
      </div>
      <input className="input" placeholder="Description (optional)" maxLength={120} value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Description" />
      <button className="btn-secondary w-full" disabled={busy || !(Number(amount) > 0)}>Add charge</button>
    </form>
  );
}

const PAY_METHODS = [
  { value: "cash", label: "Cash" }, { value: "gcash", label: "GCash" }, { value: "qr_ph", label: "QR Ph" },
  { value: "maya", label: "Maya" }, { value: "card", label: "Card" }, { value: "bank", label: "Bank transfer" },
];

/**
 * Check-out settles the folio: the balance must be fully paid and the
 * hotel's Manual BIR Sales Invoice number entered (VELTY does not issue it).
 */
function CheckOut({ busy, balance, onCheckOut }: {
  busy: boolean; balance: number; onCheckOut: (payment: number, method: string, reference: string, birRef: string) => void;
}) {
  const [payment, setPayment] = useState(String(Math.max(balance, 0)));
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [birRef, setBirRef] = useState("");
  const remaining = round2(balance - Number(payment || 0));
  const amountOk = !Number.isNaN(Number(payment)) && Number(payment) >= 0;
  return (
    <div className="space-y-2 rounded-lg bg-brand-50 p-3">
      <p className="text-sm font-semibold">Check-Out</p>
      <label className="label" htmlFor="co-pay">Payment collected now</label>
      <div className="grid grid-cols-2 gap-2">
        <input id="co-pay" className="input" inputMode="decimal" value={payment} onChange={(e) => setPayment(e.target.value)} />
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Payment method">
          {PAY_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </div>
      {method !== "cash" && Number(payment) > 0 && (
        <input className="input" placeholder="Reference number (optional)" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} aria-label="Payment reference" />
      )}
      {remaining > 0 && <p className="text-xs text-red-700">{formatPeso(remaining)} still due: collect it all to check out.</p>}
      <label className="label" htmlFor="co-bir">Manual BIR Sales Invoice Ref #</label>
      <input id="co-bir" className="input font-mono uppercase" placeholder="e.g. 0001234" maxLength={40} value={birRef} onChange={(e) => setBirRef(e.target.value)} />
      <p className="text-xs text-stone-500">Write the BIR Sales Invoice from your booklet first, then type its number here.</p>
      <button className="btn-primary w-full" disabled={busy || !amountOk || remaining > 0 || birRef.trim().length === 0}
        onClick={() => onCheckOut(Number(payment || 0), method, reference.trim(), birRef.trim())}>
        Settle folio &amp; check out (room goes to housekeeping)
      </button>
    </div>
  );
}

/** Guest Folio Summary and booking slip on 58mm / 80mm thermal paper or A4. */
function PrintSlips({ supabase, bookingId, settled, onError }: {
  supabase: StaffContext["supabase"]; bookingId: string; settled: boolean; onError: (message: string | null) => void;
}) {
  const [width, setWidth] = useState<SlipWidth>(() => (localStorage.getItem("velty.hotel.slip") as SlipWidth | null) ?? "80");
  const [busy, setBusy] = useState(false);

  async function print(kind: "folio" | "ack") {
    setBusy(true);
    onError(null);
    const { data, error } = await supabase.rpc("folio_summary", { p_booking_id: bookingId });
    setBusy(false);
    if (error || !data) {
      onError(rpcMessage(error));
      return;
    }
    const summary = data as FolioSummary;
    const lines = kind === "folio" ? folioSlipLines(summary, width) : bookingAckLines(summary, width);
    const title = `${kind === "folio" ? "Folio" : "Booking"} ${summary.booking.code ?? ""}`;
    if (!printSlip(title, lines, width)) onError("Allow pop-ups for this site to print.");
  }

  return (
    <div className="space-y-2 rounded-lg ring-1 ring-stone-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">Print</p>
        <select className="input w-auto py-1 text-sm" value={width} aria-label="Paper size"
          onChange={(e) => { setWidth(e.target.value as SlipWidth); localStorage.setItem("velty.hotel.slip", e.target.value); }}>
          <option value="58">58mm slip</option>
          <option value="80">80mm slip</option>
          <option value="a4">A4</option>
        </select>
      </div>
      <div className="flex gap-2">
        <button className="btn-secondary flex-1" disabled={busy} onClick={() => print("folio")}>Guest folio summary</button>
        {!settled && <button className="btn-secondary flex-1" disabled={busy} onClick={() => print("ack")}>Booking slip</button>}
      </div>
      <p className="text-xs text-stone-500">Slips are marked &quot;Not an official receipt&quot;. Issue the BIR Sales Invoice from your own booklet.</p>
    </div>
  );
}
