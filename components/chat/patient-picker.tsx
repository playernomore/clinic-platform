"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, Search } from "lucide-react";

import { findChatPatients } from "@/app/app/chat/actions";
import { Input } from "@/components/ui/input";

export type PickedPatient = { id: string; name: string };

/** Search-as-you-type patient picker (names only). */
export function PatientPicker({
  onPick,
  autoFocus = false,
  label = "Find a patient",
}: {
  onPick: (patient: PickedPatient) => void;
  autoFocus?: boolean;
  label?: string;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; detail: string | null }[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const rows = await findChatPatients(query);
        if (!cancelled) setResults(rows);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
        <Input
          id={id}
          autoFocus={autoFocus}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name or mobile number"
          className="pl-8"
          autoComplete="off"
        />
        {loading && <Loader2 className="absolute top-2.5 right-2.5 size-4 animate-spin text-muted-foreground" aria-hidden />}
      </div>
      <ul className="max-h-56 divide-y overflow-y-auto rounded-md border" aria-label="Patients">
        {results.length === 0 && !loading && <li className="p-3 text-sm text-muted-foreground">No patients found.</li>}
        {results.map((patient) => (
          <li key={patient.id}>
            <button
              type="button"
              onClick={() => onPick({ id: patient.id, name: patient.name })}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
            >
              <span className="truncate font-medium">{patient.name}</span>
              {patient.detail && <span className="shrink-0 text-xs text-muted-foreground">Born {patient.detail}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
