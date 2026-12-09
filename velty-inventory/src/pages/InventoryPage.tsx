import { FileText, Loader2, Lock, PackageOpen, PackagePlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ExpiryBadge } from "../components/ExpiryBadge";
import { ReceiveStockModal } from "../components/ReceiveStockModal";
import { getApi } from "../lib/api";
import { expiryStatus, NEAR_EXPIRY_DAYS, type ExpiryStatus } from "../lib/expiry";
import { formatBytes, formatDate, formatPeso } from "../lib/format";
import { canManageStock, useSession } from "../lib/session";
import type { Batch, Product } from "../lib/types";

type Filter = "all" | "near" | "expired";

const ROW_STYLES: Record<ExpiryStatus, string> = {
  expired: "bg-red-50",
  near: "bg-amber-50",
  ok: "",
};

export function InventoryPage({ onStoreChanged }: { onStoreChanged: () => void }) {
  const { store, member } = useSession();
  const api = getApi();
  const [products, setProducts] = useState<Product[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [p, b] = await Promise.all([api.listProducts(store.id), api.listBatches(store.id)]);
        if (cancelled) return;
        setProducts(p);
        setBatches(b);
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, store.id, version]);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return batches
      .map((b) => ({ batch: b, product: productById.get(b.product_id), status: expiryStatus(b.expiry_date) }))
      .filter((r) => r.product)
      .filter((r) => filter === "all" || r.status === filter)
      .filter((r) => !q || r.batch.lot_number.toLowerCase().includes(q) || r.product!.generic_name.toLowerCase().includes(q) || (r.product!.brand_name ?? "").toLowerCase().includes(q) || r.product!.sku === q);
  }, [batches, productById, filter, query]);

  const counts = useMemo(() => {
    const c = { near: 0, expired: 0 };
    for (const b of batches) {
      const s = expiryStatus(b.expiry_date);
      if (s !== "ok") c[s]++;
    }
    return c;
  }, [batches]);

  const lowStock = useMemo(() => {
    const sellable = new Map<string, number>();
    for (const b of batches) {
      if (expiryStatus(b.expiry_date) === "expired") continue;
      const p = productById.get(b.product_id);
      if (p) sellable.set(p.id, (sellable.get(p.id) ?? 0) + b.loose_pieces + b.sealed_boxes * p.tablets_per_box);
    }
    return products.filter((p) => (sellable.get(p.id) ?? 0) < p.reorder_level_pieces);
  }, [batches, products, productById]);

  async function openBox(batch: Batch) {
    setOpening(batch.id);
    setError(null);
    try {
      const updated = await api.openBox(batch.id);
      setBatches((all) => all.map((b) => (b.id === updated.id ? updated : b)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(null);
    }
  }

  async function viewInvoice(key: string) {
    try {
      window.open(await api.openInvoice(key), "_blank", "noopener");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-semibold">FEFO Batch Manager</h1>
          <p className="text-sm text-slate-600">First-expiry, first-out. Lots expiring within {NEAR_EXPIRY_DAYS} days are amber; expired lots are red and locked from the POS.</p>
        </div>
        {canManageStock(member.role) && (
          <button type="button" className="btn-primary ml-auto" onClick={() => setReceiving(true)}>
            <PackagePlus className="size-4" /> Receive Stock Batch
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Active lots" value={String(batches.length)} />
        <Stat label={`Expiring ≤ ${NEAR_EXPIRY_DAYS} days`} value={String(counts.near)} tone="amber" />
        <Stat label="Expired (locked)" value={String(counts.expired)} tone="red" />
        <Stat label="Receipt storage" value={`${formatBytes(store.storage_used_bytes)} / ${formatBytes(store.storage_limit_bytes)}`} />
      </div>

      {lowStock.length > 0 && (
        <p className="rounded-md bg-sky-50 p-2 text-sm text-sky-900">
          Below reorder level: {lowStock.map((p) => p.brand_name ?? p.generic_name).join(", ")}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(["all", "near", "expired"] as Filter[]).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-sm ${filter === f ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
            {f === "all" ? "All lots" : f === "near" ? "Near expiry" : "Expired"}
          </button>
        ))}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by product or lot…" className="input ml-auto w-64" aria-label="Filter lots" />
      </div>

      {error && <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">Lot</th>
              <th className="px-3 py-2">Expiry</th>
              <th className="px-3 py-2 text-right">Sealed boxes</th>
              <th className="px-3 py-2 text-right">Loose pcs</th>
              <th className="px-3 py-2 text-right">Total pcs</th>
              <th className="px-3 py-2 text-right">Cost/box</th>
              <th className="px-3 py-2">DR</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && <tr><td colSpan={9} className="p-4 text-slate-500"><Loader2 className="inline size-4 animate-spin" /> Loading…</td></tr>}
            {!loading && rows.length === 0 && <tr><td colSpan={9} className="p-4 text-slate-500">No lots to show.</td></tr>}
            {rows.map(({ batch: b, product: p, status }) => (
              <tr key={b.id} className={ROW_STYLES[status]}>
                <td className="px-3 py-2">
                  <p className="font-medium">{p!.brand_name ?? p!.generic_name}</p>
                  <p className="text-xs text-slate-500">{p!.generic_name} · {p!.tablets_per_box} {p!.unit_name}/box</p>
                </td>
                <td className="px-3 py-2 font-mono text-xs">{b.lot_number}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-col items-start gap-0.5">
                    <span>{formatDate(b.expiry_date)}</span>
                    <ExpiryBadge expiry={b.expiry_date} />
                  </div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{b.sealed_boxes}</td>
                <td className="px-3 py-2 text-right tabular-nums">{b.loose_pieces}</td>
                <td className="px-3 py-2 text-right tabular-nums">{b.loose_pieces + b.sealed_boxes * p!.tablets_per_box}</td>
                <td className="px-3 py-2 text-right tabular-nums">{b.cost_per_box === null ? "—" : formatPeso(b.cost_per_box)}</td>
                <td className="px-3 py-2">
                  {b.supplier_invoice_r2_key ? (
                    <button type="button" className="icon-btn" onClick={() => viewInvoice(b.supplier_invoice_r2_key!)} title="View delivery receipt" aria-label="View delivery receipt">
                      <FileText className="size-4" />
                    </button>
                  ) : <span className="text-slate-300">—</span>}
                </td>
                <td className="px-3 py-2 text-right">
                  {status === "expired" ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700"><Lock className="size-3.5" /> Locked from POS</span>
                  ) : (
                    <button type="button" className="btn-secondary whitespace-nowrap text-xs" disabled={b.sealed_boxes <= 0 || opening === b.id} onClick={() => openBox(b)}>
                      {opening === b.id ? <Loader2 className="size-3.5 animate-spin" /> : <PackageOpen className="size-3.5" />} Open 1 Box
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {receiving && (
        <ReceiveStockModal store={store} products={products} onClose={() => setReceiving(false)}
          onReceived={() => { setReceiving(false); reload(); onStoreChanged(); }} />
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "amber" | "red" }) {
  const color = tone === "amber" ? "text-amber-700" : tone === "red" ? "text-red-700" : "text-slate-900";
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-xl font-semibold ${color}`}>{value}</p>
    </div>
  );
}
