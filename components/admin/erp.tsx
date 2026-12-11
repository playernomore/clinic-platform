import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ACCESS_LABEL, type ErpBusiness } from "@/lib/erp/data";
import { cn } from "@/lib/utils";

export function ErpNotConnected({ message }: { message: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect VELTY ERP</CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        <p>The Business Management App runs on its own Supabase project. Add two secrets to this Worker (Cloudflare dashboard → Settings → Variables and Secrets):</p>
        <ul className="list-disc pl-5">
          <li><code>ERP_SUPABASE_URL</code>: the ERP project&apos;s URL</li>
          <li><code>ERP_SUPABASE_SERVICE_ROLE_KEY</code>: its service_role key (Project Settings → API)</li>
        </ul>
      </CardContent>
    </Card>
  );
}

const TONE = { ok: "bg-emerald-100 text-emerald-800", warn: "bg-amber-100 text-amber-800", bad: "bg-red-100 text-red-800", muted: "" } as const;

export function AccessBadge({ business }: { business: ErpBusiness }) {
  const a = ACCESS_LABEL[business.access] ?? ACCESS_LABEL.closed;
  return <Badge variant="secondary" className={cn(TONE[a.tone])}>{business.legacy ? "Original" : a.label}</Badge>;
}

