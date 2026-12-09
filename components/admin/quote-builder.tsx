"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";

import { createQuoteAction } from "@/app/admin/(panel)/quotes/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DFY_SERVICE_CODES, type QuoteLineInput } from "@/lib/admin/quote-rules";
import { UPGRADE_CATALOG, UPGRADE_LIST, isUpgradeCode } from "@/lib/plans";
import { formatPeso } from "@/lib/utils";

type Option = { id: string; name: string };

const line = (code = ""): QuoteLineInput =>
  isUpgradeCode(code)
    ? { code, description: UPGRADE_CATALOG[code].name, quantity: "1", unitPrice: String(UPGRADE_CATALOG[code].pricePhp) }
    : { code: "", description: "", quantity: "1", unitPrice: "" };

/**
 * Builds a quote or invoice. Starts with the five Done-For-You services so a
 * sales call can tick through them; untick by removing a line.
 */
export function QuoteBuilder(props: { clinics: Option[]; leads: Option[]; initialClinicId: string | null }) {
  const router = useRouter();
  const [kind, setKind] = useState<"quote" | "invoice">("quote");
  const [target, setTarget] = useState(props.initialClinicId ? `clinic:${props.initialClinicId}` : "");
  const [billTo, setBillTo] = useState(props.clinics.find((c) => c.id === props.initialClinicId)?.name ?? "");
  const [notes, setNotes] = useState("Payment by GCash or bank transfer. Services start once payment is confirmed. Valid for 30 days.");
  const [lines, setLines] = useState<QuoteLineInput[]>(DFY_SERVICE_CODES.map((code) => line(code)));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const total = lines.reduce((sum, row) => {
    const qty = Number(row.quantity) || 0;
    const price = Number(row.unitPrice.replace(/[,₱\s]/g, "")) || 0;
    return sum + qty * price;
  }, 0);

  function pickTarget(value: string) {
    setTarget(value);
    const [type, id] = value.split(":");
    const name = (type === "clinic" ? props.clinics : props.leads).find((item) => item.id === id)?.name;
    if (name) setBillTo(name);
  }

  function update(i: number, patch: Partial<QuoteLineInput>) {
    setLines((rows) => rows.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  }

  function save() {
    const [type, id] = target.split(":");
    startTransition(async () => {
      const result = await createQuoteAction({
        kind,
        clinicId: type === "clinic" ? id : null,
        leadId: type === "lead" ? id : null,
        billTo,
        notes,
        lines,
      });
      if (result.ok) router.push(`/admin/quotes/${result.id}`);
      else setError(result.message);
    });
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="q-kind">Type</Label>
          <NativeSelect id="q-kind" value={kind} onChange={(e) => setKind(e.target.value === "invoice" ? "invoice" : "quote")}>
            <option value="quote">Quote</option>
            <option value="invoice">Invoice</option>
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="q-target">Clinic or lead</Label>
          <NativeSelect id="q-target" value={target} onChange={(e) => pickTarget(e.target.value)}>
            <option value="">None (type a name)</option>
            <optgroup label="Clinics">
              {props.clinics.map((c) => (
                <option key={c.id} value={`clinic:${c.id}`}>
                  {c.name}
                </option>
              ))}
            </optgroup>
            {props.leads.length > 0 && (
              <optgroup label="Leads">
                {props.leads.map((l) => (
                  <option key={l.id} value={`lead:${l.id}`}>
                    {l.name}
                  </option>
                ))}
              </optgroup>
            )}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="q-billto">Bill to</Label>
          <Input id="q-billto" maxLength={160} value={billTo} onChange={(e) => setBillTo(e.target.value)} placeholder="Clinic name" />
        </div>
      </div>
      {!target.startsWith("clinic:") && (
        <p className="text-xs text-muted-foreground">
          Without a clinic, catalog items can&apos;t be applied when paid. Pick the clinic (or create it first) before marking an
          invoice paid.
        </p>
      )}

      <div className="space-y-2">
        <div className="hidden grid-cols-[1.2fr_1.6fr_4.5rem_7rem_6.5rem_2.5rem] gap-2 text-xs font-medium text-muted-foreground md:grid">
          <span>Catalog item</span>
          <span>Description</span>
          <span>Qty</span>
          <span>Unit price (₱)</span>
          <span className="text-right">Amount</span>
          <span />
        </div>
        {lines.map((row, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border p-2 md:grid-cols-[1.2fr_1.6fr_4.5rem_7rem_6.5rem_2.5rem] md:border-0 md:p-0">
            <NativeSelect
              aria-label={`Line ${i + 1} catalog item`}
              value={row.code}
              onChange={(e) => update(i, line(e.target.value))}
            >
              <option value="">Custom item</option>
              {UPGRADE_LIST.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name}
                </option>
              ))}
            </NativeSelect>
            <Input aria-label={`Line ${i + 1} description`} maxLength={200} value={row.description} onChange={(e) => update(i, { description: e.target.value })} />
            <Input
              aria-label={`Line ${i + 1} quantity`}
              inputMode="numeric"
              value={row.quantity}
              disabled={isUpgradeCode(row.code) && !UPGRADE_CATALOG[row.code].stackable}
              onChange={(e) => update(i, { quantity: e.target.value })}
            />
            <Input aria-label={`Line ${i + 1} unit price`} inputMode="decimal" value={row.unitPrice} onChange={(e) => update(i, { unitPrice: e.target.value })} />
            <span className="self-center text-right text-sm tabular-nums">
              {formatPeso((Number(row.quantity) || 0) * (Number(row.unitPrice.replace(/[,₱\s]/g, "")) || 0))}
            </span>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((rows) => rows.filter((_, j) => j !== i))}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((rows) => [...rows, line()])} disabled={lines.length >= 30}>
            <Plus aria-hidden /> Add line
          </Button>
          <p className="text-lg font-semibold tabular-nums">Total {formatPeso(total)}</p>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="q-notes">Notes (printed)</Label>
        <Textarea id="q-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="button" onClick={save} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        Save {kind}
      </Button>
    </div>
  );
}
