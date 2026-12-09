"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, PackageOpen, PencilLine } from "lucide-react";

import { adjustStockAction, openBoxAction, receiveStockAction, type DispensaryActionResult } from "@/app/app/dispensary/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { expiryState, tabletsOnHand } from "@/lib/dispensary/rules";
import type { DispensaryBatchRow } from "@/types/database";

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

function Feedback({ result }: { result: DispensaryActionResult | null }) {
  if (!result) return null;
  return (
    <p className={result.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"} role={result.ok ? "status" : "alert"}>
      {result.message}
    </p>
  );
}

export function StockTable({ batches, today }: { batches: DispensaryBatchRow[]; today: string }) {
  const router = useRouter();
  const [result, setResult] = useState<DispensaryActionResult | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sorted = [...batches].sort(
    (a, b) => a.medicine_name.localeCompare(b.medicine_name) || (a.expiry_date ?? "").localeCompare(b.expiry_date ?? ""),
  );

  function act(run: () => Promise<DispensaryActionResult>) {
    startTransition(async () => {
      const res = await run();
      setResult(res);
      if (res.ok) {
        setEditing(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-3">
      <Feedback result={result} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-2 pr-3 font-medium">Medicine</th>
              <th className="py-2 pr-3 font-medium">Lot · expiry</th>
              <th className="py-2 pr-3 text-right font-medium">Boxes</th>
              <th className="py-2 pr-3 text-right font-medium">Loose</th>
              <th className="py-2 pr-3 text-right font-medium">Price/tab</th>
              <th className="py-2 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {sorted.map((batch) => {
              const state = expiryState(batch.expiry_date, today);
              const empty = tabletsOnHand(batch) === 0;
              return (
                <tr key={batch.id} className={state === "expired" ? "bg-red-50" : state === "soon" ? "bg-amber-50" : undefined}>
                  <td className="py-2 pr-3">
                    <span className="font-medium">{batch.medicine_name}</span>
                    {batch.generic_name && <span className="block text-xs text-muted-foreground">{batch.generic_name}</span>}
                    {!batch.is_vat_exempt_eligible && <span className="block text-xs text-muted-foreground">No Senior/PWD discount</span>}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {batch.lot_number ?? "—"} · {batch.expiry_date ?? "—"}
                    {state === "expired" && <Badge variant="destructive" className="ml-2">Expired</Badge>}
                    {state === "soon" && <Badge variant="outline" className="ml-2 border-amber-400 text-amber-800">Expires soon</Badge>}
                    {empty && <Badge variant="outline" className="ml-2">Out</Badge>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {batch.boxes_in_stock} × {batch.tablets_per_box}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{batch.loose_tablets}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{peso.format(Number(batch.price_per_tablet))}</td>
                  <td className="py-2 text-right">
                    {editing === batch.id ? (
                      <AdjustForm
                        batch={batch}
                        pending={pending}
                        expired={state === "expired"}
                        onCancel={() => setEditing(null)}
                        onSave={(boxes, loose, reason) => act(() => adjustStockAction({ batchId: batch.id, boxes, loose, reason }))}
                      />
                    ) : (
                      <div className="flex flex-col items-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={pending || batch.boxes_in_stock < 1 || state === "expired"}
                          onClick={() => act(() => openBoxAction({ batchId: batch.id }))}
                        >
                          <PackageOpen aria-hidden /> Open box
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(batch.id)}>
                          <PencilLine aria-hidden /> {state === "expired" ? "Write off" : "Adjust"}
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!batches.length && <p className="text-sm text-muted-foreground">No stock yet. Receive your first batch below.</p>}
    </div>
  );
}

function AdjustForm(props: {
  batch: DispensaryBatchRow;
  pending: boolean;
  expired: boolean;
  onCancel: () => void;
  onSave: (boxes: number, loose: number, reason: string) => void;
}) {
  const [boxes, setBoxes] = useState(String(props.batch.boxes_in_stock));
  const [loose, setLoose] = useState(String(props.batch.loose_tablets));
  const [reason, setReason] = useState(props.expired ? "Expired" : "");
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      <Input aria-label="Boxes" className="h-8 w-16" inputMode="numeric" value={boxes} onChange={(e) => setBoxes(e.target.value.replace(/\D/g, ""))} />
      <Input aria-label="Loose tablets" className="h-8 w-20" inputMode="numeric" value={loose} onChange={(e) => setLoose(e.target.value.replace(/\D/g, ""))} />
      <Input aria-label="Reason" placeholder="Reason" className="h-8 w-36" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      <Button type="button" size="sm" disabled={props.pending} onClick={() => props.onSave(Number(boxes || 0), Number(loose || 0), reason)}>
        Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={props.onCancel}>
        Cancel
      </Button>
    </span>
  );
}

export function ReceiveStockForm() {
  const router = useRouter();
  const empty = { medicine: "", generic: "", lot: "", expiry: "", boxes: "1", tabletsPerBox: "100", price: "", eligible: true };
  const [form, setForm] = useState(empty);
  const [result, setResult] = useState<DispensaryActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (key: keyof typeof empty, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const res = await receiveStockAction({
        medicine: form.medicine,
        generic: form.generic,
        lot: form.lot,
        expiry: form.expiry,
        boxes: Number(form.boxes),
        tabletsPerBox: Number(form.tabletsPerBox),
        price: form.price,
        vatExemptEligible: form.eligible,
      });
      setResult(res);
      if (res.ok) {
        setForm(empty);
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rs-medicine">Medicine (brand + strength)</Label>
          <Input id="rs-medicine" required maxLength={120} value={form.medicine} onChange={(e) => set("medicine", e.target.value)} placeholder="Paracetamol 500mg" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rs-generic">Generic name</Label>
          <Input id="rs-generic" maxLength={120} value={form.generic} onChange={(e) => set("generic", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rs-lot">Lot number</Label>
          <Input id="rs-lot" maxLength={60} value={form.lot} onChange={(e) => set("lot", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rs-expiry">Expiry date</Label>
          <Input id="rs-expiry" type="date" required value={form.expiry} onChange={(e) => set("expiry", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rs-boxes">Boxes</Label>
          <Input id="rs-boxes" inputMode="numeric" required value={form.boxes} onChange={(e) => set("boxes", e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rs-per-box">Tablets per box</Label>
          <Input id="rs-per-box" inputMode="numeric" required value={form.tabletsPerBox} onChange={(e) => set("tabletsPerBox", e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rs-price">Selling price per tablet (₱)</Label>
          <Input id="rs-price" inputMode="decimal" required value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="2.50" />
        </div>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={form.eligible} onChange={(e) => set("eligible", e.target.checked)} />
          Senior/PWD discount applies
        </label>
      </div>
      <Button type="submit" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />} Receive stock
      </Button>
      <Feedback result={result} />
    </form>
  );
}
