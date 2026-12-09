import { Printer } from "lucide-react";
import { useState } from "react";

import { DISCOUNT_LABELS } from "../lib/discount";
import { formatDate, formatDateTime, formatPeso } from "../lib/format";
import type { Member, PosSale, Store } from "../lib/types";

const PAYMENT_LABELS = { cash: "Cash", qr_ph: "QR Ph", gcash: "GCash", maya: "Maya" } as const;
type Paper = "80mm" | "a5";

function printOn(paper: Paper) {
  const id = "velty-page-size";
  document.getElementById(id)?.remove();
  const style = document.createElement("style");
  style.id = id;
  style.textContent = paper === "80mm" ? "@page { size: 80mm auto; margin: 3mm; }" : "@page { size: A5; margin: 10mm; }";
  document.head.appendChild(style);
  document.documentElement.dataset.paper = paper;
  window.print();
}

export function ReceiptSlip({ sale, store, cashier }: { sale: PosSale; store: Store; cashier: Member }) {
  const [docType, setDocType] = useState<"or" | "charge">("or");
  const discounted = sale.discount_type !== "none";
  const hasRx = sale.items.some((i) => i.requires_rx || i.is_antibiotic);

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <select value={docType} onChange={(e) => setDocType(e.target.value as "or" | "charge")} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
          <option value="or">Official Receipt summary</option>
          <option value="charge">Charge Slip</option>
        </select>
        <button type="button" onClick={() => printOn("80mm")} className="btn-secondary"><Printer className="size-4" /> Print 80mm</button>
        <button type="button" onClick={() => printOn("a5")} className="btn-secondary"><Printer className="size-4" /> Print A5</button>
      </div>

      <article className="print-area receipt mx-auto max-w-sm rounded-lg border border-dashed border-slate-300 bg-white p-4 font-mono text-[12px] leading-snug text-slate-900">
        <header className="text-center">
          <p className="text-sm font-bold uppercase">{store.name}</p>
          {store.address && <p>{store.address}</p>}
          {store.tin && <p>TIN {store.tin}</p>}
          {store.fda_lto_number && <p>FDA LTO {store.fda_lto_number}</p>}
          <p className="mt-2 font-bold">{docType === "or" ? "OFFICIAL RECEIPT SUMMARY" : "CHARGE SLIP"}</p>
          <p>{sale.receipt_no}</p>
          <p>{formatDateTime(sale.created_at)}</p>
        </header>
        <hr className="my-2 border-dashed border-slate-400" />
        <table className="w-full">
          <tbody>
            {sale.items.map((i, idx) => (
              <tr key={idx} className="align-top">
                <td className="pb-1 pr-2">
                  <div>{i.brand_name ?? i.generic_name}</div>
                  <div className="text-[11px] text-slate-600">{i.generic_name}</div>
                  <div className="text-[11px] text-slate-600">
                    {i.quantity} {i.unit === "box" ? "box" : i.unit_name} @ {formatPeso(i.unit_price)}
                    {i.is_vat_exempt_eligible && discounted ? " *" : ""}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {i.batches.map((b) => `Lot ${b.lot_number} exp ${formatDate(b.expiry_date)}`).join("; ")}
                  </div>
                </td>
                <td className="text-right">{formatPeso(i.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <hr className="my-2 border-dashed border-slate-400" />
        <dl className="space-y-0.5">
          <Row label="Gross amount" value={formatPeso(sale.gross_amount)} />
          {discounted && (
            <>
              <Row label="Less: VAT exemption" value={`-${formatPeso(sale.vat_exempt_deduction)}`} />
              <Row label={`Less: 20% ${DISCOUNT_LABELS[sale.discount_type]}`} value={`-${formatPeso(sale.sc_pwd_discount)}`} />
            </>
          )}
          <Row label="NET PAYABLE" value={formatPeso(sale.net_payable)} bold />
          <Row label="Paid via" value={PAYMENT_LABELS[sale.payment_method]} />
        </dl>
        {discounted && (
          <>
            <hr className="my-2 border-dashed border-slate-400" />
            <p>{DISCOUNT_LABELS[sale.discount_type]}: {sale.customer_name}</p>
            <p>{sale.discount_type === "pwd" ? "PWD ID" : "OSCA ID"}: {sale.osca_pwd_id}</p>
            <p className="text-[10px]">* VAT-exempt, 20% discount applied (RA 9994 / RA 10754)</p>
            <p className="mt-5 border-t border-slate-500 pt-0.5 text-center text-[10px]">Customer signature</p>
          </>
        )}
        {hasRx && (
          <>
            <hr className="my-2 border-dashed border-slate-400" />
            <p>Rx by: {sale.prescriber_name}{sale.prescriber_license ? ` (${sale.prescriber_license})` : ""}</p>
            {sale.rx_reference && <p>Rx ref: {sale.rx_reference}</p>}
          </>
        )}
        <hr className="my-2 border-dashed border-slate-400" />
        <p>Cashier: {cashier.full_name ?? "Staff"}</p>
        <p className="mt-2 text-center text-[10px]">Thank you! Keep this slip for returns and warranty claims.</p>
      </article>
    </div>
  );
}

function Row({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "text-sm font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
