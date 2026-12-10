import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckCircle2, ExternalLink, RotateCcw } from "lucide-react";

import { ProductIcon } from "@/components/admin/product-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/admin/auth";
import { DEMO_SITES, demoState, type DemoState } from "@/lib/admin/demos";

import { resetDemoAction } from "./actions";

export const metadata: Metadata = { title: "Demos · VELTY Solutions Control Panel" };

export default function AdminDemosPage({ searchParams }: PageProps<"/admin/demos">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Demos</h1>
        <p className="mt-1 text-muted-foreground">
          Public demos that prospects try. Reset one before a sales call to wipe what visitors changed and bring back
          the fresh sample data. A reset takes about 2 to 3 minutes; the demo stays online while it rebuilds.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Demos searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const STATE_BADGE: Record<DemoState, { label: string; variant: "default" | "secondary" | "outline" }> = {
  ready: { label: "Reset ready", variant: "default" },
  no_hook: { label: "Reset not set up", variant: "secondary" },
  no_demo: { label: "No demo yet", variant: "outline" },
};

async function Demos({ searchParams }: { searchParams: PageProps<"/admin/demos">["searchParams"] }) {
  const admin = await requirePlatformAdmin();
  const query = await searchParams;
  const ok = typeof query.ok === "string" ? query.ok : null;
  const error = typeof query.error === "string" ? query.error : null;
  return (
    <>
      {ok && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <CheckCircle2 className="size-4" aria-hidden /> {ok}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {DEMO_SITES.map((demo) => {
          const state = admin.mode === "demo" && demo.worker ? "ready" : demoState(demo);
          const badge = STATE_BADGE[state];
          return (
            <Card key={demo.key}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <ProductIcon product={demo.product} className="size-5" />
                  </span>
                  <CardTitle className="text-base">{demo.name}</CardTitle>
                </div>
                <Badge variant={badge.variant}>{badge.label}</Badge>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                {demo.worker ? (
                  <a
                    href={demo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  >
                    {demo.url.replace(/^https:\/\//, "").replace(/\/$/, "")}
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                ) : (
                  <p className="text-muted-foreground">No public demo is deployed for this product yet.</p>
                )}
                {state === "no_hook" && (
                  <p className="text-muted-foreground">
                    To turn on reset: in Cloudflare, open Worker <code>{demo.worker}</code>, Settings, Builds, Deploy
                    Hooks, and create a hook for branch <code>main</code>. Then add its URL as the secret{" "}
                    <code>{demo.hookEnv}</code> on Worker <code>veltycare-production</code>.
                  </p>
                )}
                {state === "ready" && (
                  <form action={resetDemoAction}>
                    <input type="hidden" name="demo" value={demo.key} />
                    <Button type="submit" variant="outline" size="sm">
                      <RotateCcw aria-hidden /> Reset now
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
