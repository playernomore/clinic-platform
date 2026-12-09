import { ShieldCheck } from "lucide-react";

import { BRAND } from "@/lib/brand";

/** Dark VELTY Solutions frame shared by the staff sign-in pages. */
export function AdminAuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 items-center justify-center bg-slate-950 px-6 py-16 pb-32 text-slate-100">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300 ring-1 ring-teal-400/30">
            <ShieldCheck aria-hidden className="size-6" />
          </span>
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-teal-300 uppercase">{BRAND.company}</p>
            <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
            <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 shadow-2xl">{children}</div>
        <p className="mt-6 text-center text-xs text-slate-500">Authorized {BRAND.company} staff only.</p>
      </div>
    </main>
  );
}
