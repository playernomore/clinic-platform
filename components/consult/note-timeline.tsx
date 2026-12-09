import Link from "next/link";
import { Pill, Printer } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { RECORD_TYPE_LABEL } from "@/lib/records/rules";
import type { MedicalRecordRow } from "@/types/database";

/** Written notes, newest first. Notes are never edited; a correction is a new note. */
export function NoteTimeline({
  notes,
  canPrint,
  empty,
  visitLabel,
  dispensary = false,
}: {
  notes: MedicalRecordRow[];
  canPrint: boolean;
  empty: string;
  /** Optional "visit on …" line per note (for the chart's history view). */
  visitLabel?: (note: MedicalRecordRow) => string | null;
  /** 018: show "Send to dispensary" on prescriptions. */
  dispensary?: boolean;
}) {
  if (!notes.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="space-y-4">
      {notes.map((note) => (
        <li key={note.id} className="rounded-lg border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={note.record_type === "soap_note" ? "secondary" : "outline"}>
              {RECORD_TYPE_LABEL[note.record_type]}
            </Badge>
            <span className="font-medium">{note.title}</span>
            <span className="text-xs text-muted-foreground">
              {formatManilaDate(note.created_at)} · {formatManilaTime(note.created_at)}
            </span>
            {dispensary && note.record_type === "prescription" && (
              <Button variant="ghost" size="sm" className="ml-auto" asChild>
                <Link href={`/app/dispensary?rx=${note.id}`}>
                  <Pill aria-hidden /> Send to dispensary
                </Link>
              </Button>
            )}
            {canPrint && (
              <Button variant="ghost" size="sm" className={dispensary && note.record_type === "prescription" ? "" : "ml-auto"} asChild>
                <a href={`/api/records/${note.id}/pdf`} target="_blank" rel="noreferrer">
                  <Printer aria-hidden /> Print
                </a>
              </Button>
            )}
          </div>
          {visitLabel?.(note) && <p className="mt-1 text-xs text-muted-foreground">{visitLabel(note)}</p>}
          <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap">{note.clinical_notes}</p>
        </li>
      ))}
    </ol>
  );
}
