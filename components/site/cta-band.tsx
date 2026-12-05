import { BookButton } from "./book-button";

export function CtaBand({ bookHref, title, text }: { bookHref: string; title: string; text: string }) {
  return (
    <section className="bg-[var(--clinic-primary)] text-white">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 py-12 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h2 className="text-2xl font-bold">{title}</h2>
          <p className="mt-1 text-white/80">{text}</p>
        </div>
        <BookButton href={bookHref} className="bg-white !text-[var(--clinic-primary)] hover:bg-white/90" />
      </div>
    </section>
  );
}
