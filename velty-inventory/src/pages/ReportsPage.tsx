import { Download, Loader2, Lock, Printer } from "lucide-react";
import { useEffect, useState } from "react";

import { UpgradeModal } from "../components/UpgradeModal";
import { getApi, LogbookLockedError } from "../lib/api";
import { toCsv, downloadCsv } from "../lib/csv";
import { DISCOUNT_LABELS } from "../lib/discount";
import { manilaToday } from "../lib/expiry";
import { formatDateTime, formatPeso } from "../lib/format";
import { hasLogbookAccess } from "../lib/plans";
import { useSession } from "../lib/session";
import type { RxRow, ScPwdRow } from "../lib/types";

type Tab = "scpwd" | "rx";

export function ReportsPage({ onStoreChanged }: { onStoreChanged: () => void }) {
  const { store, member } = useSession();
  const api = getApi();
  const [tab, setTab] = useState<Tab>("scpwd");
  const [month, setMonth] = useState(() => manilaToday().slice(0, 7));
  const [scRows, setScRows] = useState<ScPwdRow[]>([]);
  const [rxRows, setRxRows] = useState<RxRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const entitled = hasLogbookAccess(store);

  useEffect(() => {
    if (!entitled) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [sc, rx] = await Promise.all([api.scPwdLogbook(store.id, month), api.rxLogbook(store.id, month)]);
        if (cancelled) return;
        setScRows(sc);
        setRxRows(rx);
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof LogbookLockedError ? "Logbook export is not included in this plan." : e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, store.id, month, entitled]);

  function exportCsv() {
    if (tab === "scpwd") {
      downloadCsv(`${store.slug}-sc-pwd-logbook-${month}.csv`, toCsv(
        ["Date/time", "OR no.", "Type", "Customer", "OSCA/PWD ID", "Items", "Gross", "VAT exemption", "20% discount", "Net payable", "Cashier"],
        scRows.map((r) => [formatDateTime(r.sold_at), r.receipt_no, DISCOUNT_LABELS[r.discount_type], r.customer_name, r.osca_pwd_id, r.items_summary,
          r.gross_amount, r.vat_exempt_deduction, r.sc_pwd_discount, r.net_payable, r.cashier_name]),
      ));
    } else {
      downloadCsv(`${store.slug}-rx-logbook-${month}.csv`, toCsv(
        ["Date/time", "OR no.", "Patient", "Prescriber", "Prescriber license", "Rx ref", "Generic name", "Brand", "Dosage form", "Qty", "Unit", "Pieces", "Lot (expiry)", "Antibiotic", "Dispensed by", "Dispenser PRC"],
        rxRows.map((r) => [formatDateTime(r.sold_at), r.receipt_no, r.customer_name, r.prescriber_name, r.prescriber_license, r.rx_reference,
          r.generic_name, r.brand_name, r.dosage_form, r.quantity, r.unit, r.pieces, r.lot_numbers, r.is_antibiotic ? "Yes" : "No", r.dispensed_by, r.dispenser_prc]),
      ));
    }
  }

  function printLogbook() {
    document.getElementById("velty-page-size")?.remove();
    const style = document.createElement("style");
    style.id = "velty-page-size";
    style.textContent = "@page { size: A4 landscape; margin: 10mm; }";
    document.head.appendChild(style);
    window.print();
  }

  const scTotals = scRows.reduce((t, r) => ({ vat: t.vat + Number(r.vat_exempt_deduction), disc: t.disc + Number(r.sc_pwd_discount) }), { vat: 0, disc: 0 });

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-semibold">Logbooks</h1>
          <p className="text-sm text-slate-600">Monthly Senior Citizen / PWD discount and Prescription / Antibiotic dispensing records.</p>
        </div>
        <label className="field ml-auto"><span>Month</span><input type="month" className="input" value={month} max={manilaToday().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} /></label>
      </div>

      <div className="no-print flex gap-1">
        <button type="button" onClick={() => setTab("scpwd")} className={`rounded-md px-3 py-1.5 text-sm ${tab === "scpwd" ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>Senior Citizen / PWD</button>
        <button type="button" onClick={() => setTab("rx")} className={`rounded-md px-3 py-1.5 text-sm ${tab === "rx" ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>Prescription / Antibiotic</button>
        {entitled && (
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn-secondary" onClick={exportCsv} disabled={loading}><Download className="size-4" /> Export CSV</button>
            <button type="button" className="btn-secondary" onClick={printLogbook} disabled={loading}><Printer className="size-4" /> Print</button>
          </div>
        )}
      </div>

      {!entitled ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <Lock className="mx-auto size-8 text-slate-400" />
          <h2 className="mt-2 text-lg font-semibold">Logbook export is a Growth feature</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Your sales are still recorded. Upgrade to Growth or Multi-Branch, or add the Logbook add-on, to view, print and export the monthly
            Senior/PWD and Rx/antibiotic logbooks.
          </p>
          <button type="button" className="btn-primary mt-4" onClick={() => setUpgrade(true)}>Unlock with QR Ph</button>
        </div>
      ) : (
        <section className="print-area rounded-lg border border-slate-200 bg-white">
          <header className="border-b border-slate-200 p-3">
            <p className="font-semibold">{store.name} — {tab === "scpwd" ? "Senior Citizen / PWD Discount Logbook" : "Prescription / Antibiotic Dispensing Logbook"}</p>
            <p className="text-xs text-slate-600">{month} · {store.address} · TIN {store.tin ?? "—"} · FDA LTO {store.fda_lto_number ?? "—"}</p>
          </header>
          {error && <p className="m-3 rounded-md bg-red-50 p-2 text-sm text-red-800">{error}</p>}
          <div className="overflow-x-auto">
            {loading ? <p className="p-4 text-sm text-slate-500"><Loader2 className="inline size-4 animate-spin" /> Loading…</p> : tab === "scpwd" ? (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left uppercase text-slate-500">
                  <tr>{["Date/time", "OR no.", "Type", "Customer", "ID no.", "Items", "Gross", "VAT exempt.", "20% disc.", "Net"].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scRows.length === 0 && <tr><td colSpan={10} className="p-3 text-slate-500">No Senior/PWD sales this month.</td></tr>}
                  {scRows.map((r) => (
                    <tr key={r.receipt_no}>
                      <td className="px-2 py-1.5 whitespace-nowrap">{formatDateTime(r.sold_at)}</td>
                      <td className="px-2 py-1.5 font-mono">{r.receipt_no}</td>
                      <td className="px-2 py-1.5">{DISCOUNT_LABELS[r.discount_type]}</td>
                      <td className="px-2 py-1.5">{r.customer_name}</td>
                      <td className="px-2 py-1.5">{r.osca_pwd_id}</td>
                      <td className="px-2 py-1.5">{r.items_summary}</td>
                      <td className="px-2 py-1.5 text-right">{formatPeso(r.gross_amount)}</td>
                      <td className="px-2 py-1.5 text-right">{formatPeso(r.vat_exempt_deduction)}</td>
                      <td className="px-2 py-1.5 text-right">{formatPeso(r.sc_pwd_discount)}</td>
                      <td className="px-2 py-1.5 text-right font-medium">{formatPeso(r.net_payable)}</td>
                    </tr>
                  ))}
                </tbody>
                {scRows.length > 0 && (
                  <tfoot className="bg-slate-50 font-medium">
                    <tr><td colSpan={7} className="px-2 py-2 text-right">Totals ({scRows.length} sales)</td><td className="px-2 py-2 text-right">{formatPeso(scTotals.vat)}</td><td className="px-2 py-2 text-right">{formatPeso(scTotals.disc)}</td><td /></tr>
                  </tfoot>
                )}
              </table>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left uppercase text-slate-500">
                  <tr>{["Date/time", "OR no.", "Patient", "Prescriber", "License", "Generic (brand)", "Qty", "Lot (expiry)", "Antibiotic", "Dispensed by"].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rxRows.length === 0 && <tr><td colSpan={10} className="p-3 text-slate-500">No prescription items dispensed this month.</td></tr>}
                  {rxRows.map((r, i) => (
                    <tr key={`${r.receipt_no}-${i}`}>
                      <td className="px-2 py-1.5 whitespace-nowrap">{formatDateTime(r.sold_at)}</td>
                      <td className="px-2 py-1.5 font-mono">{r.receipt_no}</td>
                      <td className="px-2 py-1.5">{r.customer_name}</td>
                      <td className="px-2 py-1.5">{r.prescriber_name}</td>
                      <td className="px-2 py-1.5">{r.prescriber_license}</td>
                      <td className="px-2 py-1.5">{r.generic_name}{r.brand_name ? ` (${r.brand_name})` : ""}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.quantity} {r.unit === "box" ? "box" : "pc"} ({r.pieces} pcs)</td>
                      <td className="px-2 py-1.5">{r.lot_numbers}</td>
                      <td className="px-2 py-1.5">{r.is_antibiotic ? "Yes" : "No"}</td>
                      <td className="px-2 py-1.5">{r.dispensed_by}{r.dispenser_prc ? ` · PRC ${r.dispenser_prc}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {upgrade && (
        <UpgradeModal store={store} member={member} onClose={() => setUpgrade(false)} onRequested={onStoreChanged} />
      )}
    </div>
  );
}
