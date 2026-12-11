import { MessageCircle, Phone } from "lucide-react";

import { setInventoryLeadStatusAction } from "@/app/admin/(panel)/leads/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { LEAD_STATUSES, STATUS_TONE } from "@/lib/admin/leads";
import { INVENTORY_LEAD_TYPES, listInventoryLeads } from "@/lib/inventory/leads";
import { formatManilaDate, formatMobile } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * "Ask for pricing" requests from the VELTY Inventory website, on the shared
 * Leads page. Read from the Inventory Supabase project (lib/inventory/leads.ts).
 */
export async function InventoryLeads() {
  const admin = await requirePlatformAdmin();
  const result = await listInventoryLeads(admin);

  return (
    <section className="space-y-3" aria-labelledby="inventory-leads">
      <div>
        <h2 id="inventory-leads" className="text-xl font-semibold tracking-tight">
          VELTY Inventory website requests
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Pharmacies and stores that pressed &ldquo;Ask for pricing&rdquo; on velty.inventory.veltysolutions.com.
        </p>
      </div>
      <Card className="gap-0 py-0">
        {!result.connected ? (
          <p className="p-6 text-sm text-muted-foreground">
            VELTY Inventory is not connected. Set INVENTORY_SUPABASE_URL and INVENTORY_SUPABASE_SERVICE_ROLE_KEY to see these requests.
          </p>
        ) : result.error ? (
          <p className="p-6 text-sm text-destructive">{result.error}</p>
        ) : result.leads.length === 0 ? (
          <p className="p-8 text-center text-muted-foreground">No requests yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">Business</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Wants</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Received</th>
                </tr>
              </thead>
              <tbody>
                {result.leads.map((lead) => (
                  <tr key={lead.id} className="border-b align-top last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <p className="font-medium">{lead.business_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[INVENTORY_LEAD_TYPES[lead.business_type] ?? lead.business_type, lead.city].filter(Boolean).join(" · ")}
                      </p>
                      {lead.message && <p className="mt-1 max-w-xs text-xs whitespace-pre-line">{lead.message}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <p>{lead.name}</p>
                      <span className="mt-0.5 flex items-center gap-2 text-xs">
                        <a href={`tel:${lead.mobile}`} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                          <Phone className="size-3" aria-hidden /> {formatMobile(lead.mobile)}
                        </a>
                        <a
                          href={`viber://chat?number=%2B63${lead.mobile.slice(1)}`}
                          className="inline-flex items-center gap-1 text-violet-700 hover:underline"
                        >
                          <MessageCircle className="size-3" aria-hidden /> Viber
                        </a>
                      </span>
                      {lead.email && (
                        <a href={`mailto:${lead.email}`} className="text-xs text-muted-foreground hover:underline">
                          {lead.email}
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {lead.interested_package ? `Package ${lead.interested_package}` : "Not sure yet"}
                      {lead.branches != null && <p className="text-xs">{lead.branches} branch{lead.branches === 1 ? "" : "es"}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_TONE[lead.status])}>
                        {LEAD_STATUSES.find((s) => s.value === lead.status)?.label ?? lead.status}
                      </span>
                      <form key={lead.status} action={setInventoryLeadStatusAction} className="mt-2 flex items-center gap-1">
                        <input type="hidden" name="leadId" value={lead.id} />
                        <NativeSelect name="status" defaultValue={lead.status} className="h-8 w-auto text-xs" aria-label={`Status for ${lead.business_name}`}>
                          {LEAD_STATUSES.map(({ value, label }) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </NativeSelect>
                        <Button type="submit" size="sm" variant="outline">
                          Save
                        </Button>
                      </form>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{formatManilaDate(lead.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  );
}
