import { Printer } from "lucide-react";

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
}: {
  notes: MedicalRecordRow[];
  canPrint: boolean;
  empty: string;
  /** Optional "visit on …" line per note (for the chart's history view). */
  visitLabel?: (note: MedicalRecordRow) => string | null;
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
            {canPrint && (
              <Button variant="ghost" size="sm" className="ml-auto" asChild>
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
