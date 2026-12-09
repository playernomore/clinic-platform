import { Loader2, Upload } from "lucide-react";
import { useState, type FormEvent } from "react";

import { getApi } from "../lib/api";
import { manilaToday } from "../lib/expiry";
import { formatBytes } from "../lib/format";
import type { NewProductInput, Product, Store } from "../lib/types";
import { Modal } from "./Modal";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,application/pdf";
const MAX_BYTES = 15 * 1024 * 1024;

const EMPTY_PRODUCT: NewProductInput = {
  sku: "", barcode: null, brand_name: "", generic_name: "", dosage_form: "tablet", unit_name: "tablet",
  tablets_per_box: 1, retail_price_per_piece: null, retail_price_per_box: null, is_vat_exempt_eligible: true,
  requires_rx: false, is_antibiotic: false, reorder_level_pieces: 50,
};

export function ReceiveStockModal({ store, products, onClose, onReceived }: {
  store: Store;
  products: Product[];
  onClose: () => void;
  onReceived: () => void;
}) {
  const [productId, setProductId] = useState(products[0]?.id ?? "new");
  const [np, setNp] = useState<NewProductInput>(EMPTY_PRODUCT);
  const [lot, setLot] = useState("");
  const [expiry, setExpiry] = useState("");
  const [boxes, setBoxes] = useState(1);
  const [loose, setLoose] = useState(0);
  const [cost, setCost] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const storageLeft = store.storage_limit_bytes - store.storage_used_bytes;
  const isNew = productId === "new";
  const set = <K extends keyof NewProductInput>(k: K, v: NewProductInput[K]) => setNp((p) => ({ ...p, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (expiry <= manilaToday()) return setError("That expiry date has already passed. Expired stock cannot be received for sale.");
    if (boxes + loose <= 0) return setError("Enter at least one sealed box or loose piece.");
    if (file && file.size > MAX_BYTES) return setError("The receipt file must be 15 MB or smaller.");
    if (file && file.size > storageLeft) return setError("Not enough storage left on this plan for that file.");
    const api = getApi();
    try {
      let pid = productId;
      if (isNew) {
        if (!np.sku.trim() || !np.generic_name.trim()) return setError("New products need a SKU/barcode and a generic name.");
        setBusy("Saving product…");
        pid = (await api.createProduct(store.id, { ...np, barcode: np.barcode || np.sku, brand_name: np.brand_name || null })).id;
      }
      let key: string | null = null;
      if (file) {
        setBusy("Uploading delivery receipt…");
        key = await api.uploadInvoice(store.id, file);
      }
      setBusy("Saving batch…");
      await api.receiveBatch(store.id, {
        product_id: pid, lot_number: lot.trim(), expiry_date: expiry, sealed_boxes: boxes, loose_pieces: loose,
        cost_per_box: cost === "" ? null : Number(cost),
      }, key);
      onReceived();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal title="Receive Stock Batch" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <label className="field">
          <span>Product</span>
          <select value={productId} onChange={(e) => setProductId(e.target.value)} className="input">
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.brand_name ? `${p.brand_name} — ` : ""}{p.generic_name} ({p.tablets_per_box}/{p.unit_name === "tablet" ? "box" : "pack"})</option>
            ))}
            <option value="new">+ New product…</option>
          </select>
        </label>

        {isNew && (
          <fieldset className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm font-medium text-slate-700">New product</legend>
            <label className="field"><span>SKU / barcode</span><input className="input" required value={np.sku} onChange={(e) => set("sku", e.target.value)} /></label>
            <label className="field"><span>Brand name</span><input className="input" value={np.brand_name ?? ""} onChange={(e) => set("brand_name", e.target.value)} /></label>
            <label className="field"><span>Generic name</span><input className="input" required value={np.generic_name} onChange={(e) => set("generic_name", e.target.value)} /></label>
            <label className="field"><span>Dosage form</span><input className="input" value={np.dosage_form ?? ""} onChange={(e) => set("dosage_form", e.target.value)} /></label>
            <label className="field"><span>Unit name</span><input className="input" value={np.unit_name} onChange={(e) => set("unit_name", e.target.value)} /></label>
            <label className="field"><span>Pieces per box</span><input className="input" type="number" min={1} value={np.tablets_per_box} onChange={(e) => set("tablets_per_box", Math.max(1, Number(e.target.value)))} /></label>
            <label className="field"><span>Price / piece (₱)</span><input className="input" type="number" min={0} step="0.01" value={np.retail_price_per_piece ?? ""} onChange={(e) => set("retail_price_per_piece", e.target.value === "" ? null : Number(e.target.value))} /></label>
            <label className="field"><span>Price / box (₱)</span><input className="input" type="number" min={0} step="0.01" value={np.retail_price_per_box ?? ""} onChange={(e) => set("retail_price_per_box", e.target.value === "" ? null : Number(e.target.value))} /></label>
            <label className="field"><span>Reorder level (pcs)</span><input className="input" type="number" min={0} value={np.reorder_level_pieces} onChange={(e) => set("reorder_level_pieces", Number(e.target.value))} /></label>
            <div className="col-span-full flex flex-wrap gap-4 text-sm">
              <label className="check"><input type="checkbox" checked={np.is_vat_exempt_eligible} onChange={(e) => set("is_vat_exempt_eligible", e.target.checked)} /> SC/PWD VAT-exempt eligible</label>
              <label className="check"><input type="checkbox" checked={np.requires_rx} onChange={(e) => set("requires_rx", e.target.checked)} /> Requires prescription</label>
              <label className="check"><input type="checkbox" checked={np.is_antibiotic} onChange={(e) => set("is_antibiotic", e.target.checked)} /> Antibiotic</label>
            </div>
          </fieldset>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="field"><span>Lot / batch no.</span><input className="input" required value={lot} onChange={(e) => setLot(e.target.value)} /></label>
          <label className="field"><span>Expiry date</span><input className="input" type="date" required value={expiry} onChange={(e) => setExpiry(e.target.value)} /></label>
          <label className="field"><span>Cost per box (₱)</span><input className="input" type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
          <label className="field"><span>Sealed boxes</span><input className="input" type="number" min={0} value={boxes} onChange={(e) => setBoxes(Math.max(0, Number(e.target.value)))} /></label>
          <label className="field"><span>Loose pieces</span><input className="input" type="number" min={0} value={loose} onChange={(e) => setLoose(Math.max(0, Number(e.target.value)))} /></label>
        </div>

        <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-slate-300 p-4 text-center text-sm text-slate-600 hover:border-teal-500">
          <Upload className="size-5" />
          <span>{file ? `${file.name} (${formatBytes(file.size)})` : "Supplier delivery receipt: photo or PDF (optional)"}</span>
          <span className="text-xs text-slate-500">Stored in Cloudflare R2 · {formatBytes(Math.max(storageLeft, 0))} left on your plan</span>
          <input type="file" accept={ACCEPT} capture="environment" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>

        {error && <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={!!busy}>
            {busy ? <><Loader2 className="size-4 animate-spin" /> {busy}</> : "Receive batch"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
