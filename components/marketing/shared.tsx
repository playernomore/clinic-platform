import { ShieldCheck } from "lucide-react";

import { BRAND_CREDIT } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-bold text-slate-900", className)} title={BRAND_CREDIT}>
      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-teal-600 text-white">
        <ShieldCheck className="size-4" aria-hidden />
      </span>
      <span>
        VELTY <span className="text-teal-600">Care</span>
      </span>
    </span>
  );
}


export function SectionHeading({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold tracking-wide text-teal-700 uppercase">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-bold tracking-tight text-balance">{title}</h2>
      {text && <p className="mt-3 text-slate-600">{text}</p>}
    </div>
  );
}


export function Limit({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-semibold text-slate-900">{value}</dd>
    </div>
  );
}

/** A small illustrative mock of the live queue, drawn in HTML. */
