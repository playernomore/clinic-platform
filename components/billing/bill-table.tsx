"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { setClaimsAction } from "@/app/app/billing/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CLAIM_LABEL, methodLabel, peso, type BillListItem } from "@/lib/billing/types";
import { cn } from "@/lib/utils";
import type { HmoClaimStatus } from "@/types/database";

const claimVariant: Record<HmoClaimStatus, "default" | "secondary" | "outline" | "destructive"> = {
  pending: "outline",
  submitted: "secondary",
  paid: "default",
  denied: "destructive",
};

function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" });
}

/** The billing log, with tick boxes on live HMO bills for updating claims in bulk. */
export function BillTable({ bills, today }: { bills: BillListItem[]; today: string }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<HmoClaimStatus>("submitted");
  const [on, setOn] = useState(today);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const claimable = bills.filter((b) => !b.voided_at && b.hmo_claim_status);
  const allTicked = claimable.length > 0 && claimable.every((b) => selected.has(b.id));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function apply() {
    setMessage(null);
    startTransition(async () => {
      const result = await setClaimsAction([...selected], status, on);
      setMessage({ ok: result.ok, text: result.message });
      if (result.ok) {
        setSelected(new Set());
        router.refresh();
      }
    });
  }

  if (!bills.length) {
    return <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">No bills match these filters.</p>;
  }

  return (
    <div className="space-y-3">
      {claimable.length > 0 && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
          <p className="text-sm font-medium">
            HMO claims: {selected.size} ticked
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="claim-status">Mark as</Label>
            <NativeSelect id="claim-status" value={status} onChange={(e) => setStatus(e.target.value as HmoClaimStatus)}>
              <option value="submitted">Submitted to HMO</option>
              <option value="paid">Paid by HMO</option>
              <option value="denied">Denied by HMO</option>
              <option value="pending">Back to pending</option>
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="claim-on">On</Label>
            <Input id="claim-on" type="date" value={on} onChange={(e) => setOn(e.target.value)} className="w-40" />
          </div>
          <Button onClick={apply} disabled={pending || selected.size === 0}>
            {pending && <Loader2 className="animate-spin" aria-hidden />} Update claims
          </Button>
          {message && (
            <p role="status" className={cn("w-full text-sm", message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
              {message.text}
            </p>
          )}
        </div>
      )}
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2">
                {claimable.length > 0 && (
                  <input
                    type="checkbox"
                    aria-label="Tick all HMO bills"
                    checked={allTicked}
                    onChange={() => setSelected(allTicked ? new Set() : new Set(claimable.map((b) => b.id)))}
                  />
                )}
              </th>
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Patient</th>
              <th className="px-3 py-2 font-medium">OR no.</th>
              <th className="px-3 py-2 text-right font-medium">Charges</th>
              <th className="px-3 py-2 font-medium">HMO</th>
              <th className="px-3 py-2 text-right font-medium">Senior/PWD</th>
              <th className="px-3 py-2 text-right font-medium">Patient due</th>
              <th className="px-3 py-2 text-right font-medium">Paid</th>
              <th className="px-3 py-2 font-medium">Payment</th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => {
              const balance = Number(b.patient_due_php) - Number(b.paid_php);
              const canTick = !b.voided_at && !!b.hmo_claim_status;
              return (
                <tr key={b.id} className={cn("border-b last:border-0", b.voided_at && "text-muted-foreground line-through")}>
                  <td className="px-3 py-2">
                    {canTick && (
                      <input
                        type="checkbox"
                        aria-label={`Tick HMO bill for ${b.patient_name}`}
                        checked={selected.has(b.id)}
                        onChange={() => toggle(b.id)}
                      />
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{dateLabel(b.created_at)}</td>
                  <td className="px-3 py-2">
                    <Link href={`/app/billing/visit/${b.appointment_id}`} className="font-medium hover:underline">
                      {b.patient_name}
                    </Link>
                    {b.voided_at && <span className="block text-xs no-underline">Voided: {b.void_reason}</span>}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{b.or_number ?? "–"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{peso(b.gross_php)}</td>
                  <td className="px-3 py-2">
                    {b.hmo_provider ? (
                      <div className="space-y-0.5">
                        <span className="whitespace-nowrap">
                          {b.hmo_provider} · <span className="tabular-nums">{peso(b.hmo_covered_php)}</span>
                        </span>
                        {b.hmo_claim_status && !b.voided_at && (
                          <Badge variant={claimVariant[b.hmo_claim_status]} className="block w-fit">
                            {CLAIM_LABEL[b.hmo_claim_status]}
                          </Badge>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">Self-pay</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {b.senior_pwd_id ? `− ${peso(Number(b.discount_php) + Number(b.vat_exempt_php))}` : "–"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{peso(b.patient_due_php)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {peso(b.paid_php)}
                    {balance > 0 && !b.voided_at && (
                      <span className="block text-xs text-destructive no-underline">{peso(balance)} due</span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{methodLabel(b.payment_method)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
