import { AlertTriangle, Loader2, Minus, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { ExpiryBadge } from "../components/ExpiryBadge";
import { Modal } from "../components/Modal";
import { ReceiptSlip } from "../components/ReceiptSlip";
import { getApi } from "../lib/api";
import { computeSaleTotals, DISCOUNT_LABELS, type DiscountType } from "../lib/discount";
import type { SaleUnit } from "../lib/fefo";
import { formatPeso } from "../lib/format";
import { useSession } from "../lib/session";
import type { PaymentMethod, PosSale, SearchResult } from "../lib/types";

interface CartLine {
  key: string;
  product: SearchResult;
  unit: SaleUnit;
  quantity: number;
}

const PAYMENTS: { id: PaymentMethod; label: string }[] = [
  { id: "cash", label: "Cash" },
  { id: "qr_ph", label: "QR Ph" },
  { id: "gcash", label: "GCash" },
  { id: "maya", label: "Maya" },
];

function unitPrice(p: SearchResult, unit: SaleUnit): number | null {
  const v = unit === "box" ? p.retail_price_per_box : p.retail_price_per_piece;
  return v === null ? null : Number(v);
}

function piecesFor(line: CartLine): number {
  return line.unit === "box" ? line.quantity * line.product.tablets_per_box : line.quantity;
}

export function PosPage() {
  const { store, member } = useSession();
  const api = getApi();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState<DiscountType>("none");
  const [oscaId, setOscaId] = useState("");
  const [customer, setCustomer] = useState("");
  const [prescriber, setPrescriber] = useState("");
  const [prescriberLicense, setPrescriberLicense] = useState("");
  const [rxRef, setRxRef] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("cash");
  const [tendered, setTendered] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<PosSale | null>(null);
  const [searchVersion, setSearchVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const rows = await api.searchProducts(store.id, query);
        if (!cancelled) setResults(rows);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [api, store.id, query, searchVersion]);

  const totals = useMemo(
    () =>
      computeSaleTotals(
        cart.map((l) => ({ quantity: l.quantity, unitPrice: unitPrice(l.product, l.unit) ?? 0, isVatExemptEligible: l.product.is_vat_exempt_eligible })),
        discount,
      ),
    [cart, discount],
  );
  const hasRx = cart.some((l) => l.product.requires_rx || l.product.is_antibiotic);
  const change = payment === "cash" && tendered !== "" ? Number(tendered) - totals.netPayable : null;

  function addToCart(p: SearchResult, unit: SaleUnit) {
    setError(null);
    if (unitPrice(p, unit) === null) return setError(`No ${unit} price set for ${p.brand_name ?? p.generic_name}.`);
    setCart((c) => {
      const key = `${p.product_id}:${unit}`;
      const found = c.find((l) => l.key === key);
      if (found) return c.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      return [...c, { key, product: p, unit, quantity: 1 }];
    });
  }

  async function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    // Barcode scanners type the code and press Enter: look it up now (not the
    // debounced list, which may still show the previous query) and add it.
    const q = query.trim().toLowerCase();
    if (!q) return;
    try {
      const rows = await api.searchProducts(store.id, q);
      const exact = rows.find((r) => r.sku.toLowerCase() === q || r.barcode?.toLowerCase() === q) ?? (rows.length === 1 ? rows[0] : undefined);
      if (exact) {
        addToCart(exact, "piece");
        setQuery("");
      } else {
        setResults(rows);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function setQty(key: string, quantity: number) {
    setCart((c) => c.map((l) => (l.key === key ? { ...l, quantity: Math.max(1, Math.floor(quantity) || 1) } : l)));
  }

  async function checkout() {
    setError(null);
    if (cart.length === 0) return;
    if (discount !== "none" && (!oscaId.trim() || !customer.trim())) {
      return setError(`${DISCOUNT_LABELS[discount]} discount needs the ${discount === "pwd" ? "PWD" : "OSCA"} ID number and the customer's name.`);
    }
    if (hasRx && !prescriber.trim()) return setError("Prescription items need the prescribing doctor's name for the Rx logbook.");
    if (change !== null && change < 0) return setError("Cash tendered is less than the net payable.");
    setSubmitting(true);
    try {
      const sale = await api.completeSale(store.id, {
        items: cart.map((l) => ({ product_id: l.product.product_id, quantity: l.quantity, unit: l.unit })),
        discount_type: discount,
        osca_pwd_id: discount !== "none" ? oscaId : undefined,
        customer_name: customer || undefined,
        payment_method: payment,
        prescriber_name: hasRx ? prescriber : undefined,
        prescriber_license: hasRx ? prescriberLicense : undefined,
        rx_reference: hasRx ? rxRef : undefined,
      });
      setLastSale(sale);
      setCart([]);
      setDiscount("none");
      setOscaId("");
      setCustomer("");
      setPrescriber("");
      setPrescriberLicense("");
      setRxRef("");
      setTendered("");
      setSearchVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_420px]">
      <section className="space-y-3">
        <form onSubmit={onSearchSubmit} className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input ref={searchRef} autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Scan barcode or type brand / generic name…" aria-label="Search products"
            className="w-full rounded-lg border border-slate-300 bg-white py-3 pl-10 pr-10 text-base shadow-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20" />
          {searching && <Loader2 className="absolute right-3 top-1/2 size-5 -translate-y-1/2 animate-spin text-slate-400" />}
        </form>

        <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {results.length === 0 && !searching && <li className="p-4 text-sm text-slate-500">No products match.</li>}
          {results.map((p) => {
            const sellable = p.available_pieces > 0;
            return (
              <li key={p.product_id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">
                    {p.brand_name ?? p.generic_name}
                    {(p.requires_rx || p.is_antibiotic) && <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">{p.is_antibiotic ? "Rx · ANTIBIOTIC" : "Rx"}</span>}
                  </p>
                  <p className="truncate text-sm text-slate-600">{p.generic_name} · {p.dosage_form} · SKU {p.sku}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    {p.fefo_lot_number ? <span className="font-mono">FEFO lot {p.fefo_lot_number}</span> : null}
                    <ExpiryBadge expiry={p.fefo_expiry_date} />
                    {p.fefo_lot_number && <span>{p.fefo_loose_pieces} loose · {p.fefo_sealed_boxes} sealed box(es)</span>}
                    <span className={sellable ? "text-slate-500" : "font-medium text-red-700"}>{p.available_pieces} {p.unit_name}(s) sellable</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={!sellable || p.retail_price_per_piece === null} onClick={() => addToCart(p, "piece")} className="btn-secondary text-sm">
                    + {p.unit_name} <span className="text-slate-500">{formatPeso(p.retail_price_per_piece)}</span>
                  </button>
                  {p.tablets_per_box > 1 && (
                    <button type="button" disabled={p.available_boxes <= 0 || p.retail_price_per_box === null} onClick={() => addToCart(p, "box")} className="btn-secondary text-sm">
                      + box/{p.tablets_per_box} <span className="text-slate-500">{formatPeso(p.retail_price_per_box)}</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <aside className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 lg:sticky lg:top-20 lg:self-start">
        <h2 className="text-lg font-semibold">Cart</h2>
        {cart.length === 0 ? (
          <p className="text-sm text-slate-500">Scan or search to add items.</p>
        ) : (
          <ul className="space-y-2">
            {cart.map((l) => {
              const price = unitPrice(l.product, l.unit) ?? 0;
              const over = piecesFor(l) > l.product.available_pieces || (l.unit === "box" && l.quantity > l.product.available_boxes);
              return (
                <li key={l.key} className="rounded-md border border-slate-100 p-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{l.product.brand_name ?? l.product.generic_name}</p>
                      <p className="text-xs text-slate-500">{formatPeso(price)} / {l.unit === "box" ? `box of ${l.product.tablets_per_box}` : l.product.unit_name}</p>
                    </div>
                    <p className="text-sm font-semibold">{formatPeso(price * l.quantity)}</p>
                  </div>
                  <div className="mt-1 flex items-center gap-1">
                    <button type="button" className="icon-btn" onClick={() => setQty(l.key, l.quantity - 1)} aria-label="Less"><Minus className="size-3.5" /></button>
                    <input type="number" min={1} value={l.quantity} onChange={(e) => setQty(l.key, Number(e.target.value))} className="w-16 rounded border border-slate-300 px-2 py-1 text-center text-sm" aria-label="Quantity" />
                    <button type="button" className="icon-btn" onClick={() => setQty(l.key, l.quantity + 1)} aria-label="More"><Plus className="size-3.5" /></button>
                    {over && <span className="ml-1 flex items-center gap-1 text-xs text-red-700"><AlertTriangle className="size-3.5" /> exceeds stock</span>}
                    <button type="button" className="icon-btn ml-auto" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))} aria-label="Remove"><Trash2 className="size-3.5" /></button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <fieldset className="space-y-2 rounded-md bg-slate-50 p-3">
          <legend className="sr-only">Senior Citizen / PWD discount</legend>
          <div className="flex gap-1" role="radiogroup" aria-label="Discount">
            {(["none", "senior_citizen", "pwd"] as DiscountType[]).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={discount === d} onClick={() => setDiscount(d)}
                className={`flex-1 rounded-md px-2 py-1.5 text-sm font-medium ${discount === d ? "bg-teal-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
                {d === "none" ? "Regular" : DISCOUNT_LABELS[d]}
              </button>
            ))}
          </div>
          {discount !== "none" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="field"><span>{discount === "pwd" ? "PWD ID no." : "OSCA ID no."}</span><input className="input" value={oscaId} onChange={(e) => setOscaId(e.target.value)} /></label>
              <label className="field"><span>Customer name</span><input className="input" value={customer} onChange={(e) => setCustomer(e.target.value)} /></label>
            </div>
          )}
        </fieldset>

        {hasRx && (
          <fieldset className="grid grid-cols-2 gap-2 rounded-md bg-rose-50 p-3">
            <legend className="sr-only">Prescription details</legend>
            <p className="col-span-2 text-xs font-medium text-rose-900">Prescription / antibiotic: record for the Rx logbook</p>
            <label className="field"><span>Prescribing doctor</span><input className="input" value={prescriber} onChange={(e) => setPrescriber(e.target.value)} /></label>
            <label className="field"><span>PRC / S2 license</span><input className="input" value={prescriberLicense} onChange={(e) => setPrescriberLicense(e.target.value)} /></label>
            <label className="field"><span>Rx reference</span><input className="input" value={rxRef} onChange={(e) => setRxRef(e.target.value)} /></label>
            {discount === "none" && <label className="field"><span>Patient name</span><input className="input" value={customer} onChange={(e) => setCustomer(e.target.value)} /></label>}
          </fieldset>
        )}

        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt>Gross</dt><dd>{formatPeso(totals.gross)}</dd></div>
          {discount !== "none" && (
            <>
              <div className="flex justify-between text-slate-600"><dt>VAT-exempt price (eligible ÷ 1.12)</dt><dd>{formatPeso(totals.vatExemptPrice)}</dd></div>
              <div className="flex justify-between text-slate-600"><dt>Less VAT deduction</dt><dd>−{formatPeso(totals.vatExemptDeduction)}</dd></div>
              <div className="flex justify-between text-slate-600"><dt>Less 20% {DISCOUNT_LABELS[discount]}</dt><dd>−{formatPeso(totals.scPwdDiscount)}</dd></div>
            </>
          )}
          <div className="flex justify-between border-t border-slate-200 pt-1 text-lg font-bold"><dt>Net payable</dt><dd>{formatPeso(totals.netPayable)}</dd></div>
        </dl>

        <div className="flex gap-1">
          {PAYMENTS.map((p) => (
            <button key={p.id} type="button" onClick={() => setPayment(p.id)}
              className={`flex-1 rounded-md px-2 py-1.5 text-sm ${payment === p.id ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>{p.label}</button>
          ))}
        </div>
        {payment === "cash" && (
          <div className="grid grid-cols-2 items-end gap-2">
            <label className="field"><span>Cash tendered</span><input className="input" type="number" min={0} step="0.01" value={tendered} onChange={(e) => setTendered(e.target.value)} /></label>
            <p className="pb-2 text-right text-sm">Change: <strong>{change === null ? "—" : formatPeso(Math.max(change, 0))}</strong></p>
          </div>
        )}

        {error && <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p>}
        <button type="button" onClick={checkout} disabled={cart.length === 0 || submitting} className="btn-primary w-full py-3 text-base">
          {submitting ? <><Loader2 className="size-4 animate-spin" /> Completing sale…</> : `Complete sale · ${formatPeso(totals.netPayable)}`}
        </button>
      </aside>

      {lastSale && (
        <Modal title={`Sale complete · ${lastSale.receipt_no}`} onClose={() => { setLastSale(null); searchRef.current?.focus(); }}>
          <ReceiptSlip sale={lastSale} store={store} cashier={member} />
        </Modal>
      )}
    </div>
  );
}
