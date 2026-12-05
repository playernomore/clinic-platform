/** Fallback while a public page resolves its clinic. */
export function PageSkeleton() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse px-6 py-14">
      <div className="h-10 w-1/2 rounded bg-muted" />
      <div className="mt-4 h-5 w-1/3 rounded bg-muted" />
      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        <div className="h-40 rounded-xl bg-muted" />
        <div className="h-40 rounded-xl bg-muted" />
        <div className="h-40 rounded-xl bg-muted" />
      </div>
    </div>
  );
}
