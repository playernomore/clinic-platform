import { ShieldCheck } from "lucide-react";

export function HmoList({ hmos }: { hmos: string[] }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <h3 className="flex items-center gap-2 font-semibold">
        <ShieldCheck className="size-5 text-[var(--clinic-primary)]" aria-hidden /> Accepted HMOs
      </h3>
      {hmos.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {hmos.map((hmo) => (
            <li key={hmo} className="rounded-full border px-3 py-1 text-sm font-medium">
              {hmo}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Self-pay patients welcome.</p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Senior citizen and PWD discounts (20%) honored with a valid ID. Bring your HMO card and a valid ID on your
        visit.
      </p>
    </div>
  );
}
