"use client";

import { useState } from "react";
import { ExternalLink, FileImage, FileText, Loader2 } from "lucide-react";

import { openRecord } from "@/app/app/patients/[id]/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatManilaDate } from "@/lib/format";
import { RECORD_TYPE_LABEL, formatBytes } from "@/lib/records/rules";
import type { RecordType } from "@/types/database";

export type RecordListItem = {
  id: string;
  title: string;
  recordType: RecordType;
  createdAt: string;
  sizeBytes: number | null;
  mimeType: string | null;
  hasFile: boolean;
};

/** Each "Open" asks the server for a 15-minute signed link and logs the view. */
export function RecordList({
  records,
  emptyText = "No files yet. Upload lab results, imaging or certificates above.",
}: {
  records: RecordListItem[];
  emptyText?: string;
}) {
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(id: string) {
    setError(null);
    setOpening(id);
    // Open the tab during the click so pop-up blockers allow it, then point it at the signed URL.
    const tab = window.open("about:blank", "_blank");
    const result = await openRecord(id);
    setOpening(null);
    if ("url" in result) {
      const url = new URL(result.url, window.location.href).toString(); // demo links are relative
      if (tab) tab.location.href = url; else window.location.assign(url);
    } else {
      tab?.close();
      setError("That file could not be opened. It may have been removed.");
    }
  }

  if (records.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-lg border">
        {records.map((record) => {
          const Icon = record.mimeType?.startsWith("image/") ? FileImage : FileText;
          return (
            <li key={record.id} className="flex items-center gap-3 p-3">
              <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{record.title}</p>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <Badge variant="outline">{RECORD_TYPE_LABEL[record.recordType]}</Badge>
                  <span>{formatManilaDate(record.createdAt)}</span>
                  {record.sizeBytes ? <span>{formatBytes(record.sizeBytes)}</span> : null}
                </p>
              </div>
              {record.hasFile && (
                <Button size="sm" variant="outline" onClick={() => open(record.id)} disabled={opening === record.id}>
                  {opening === record.id ? <Loader2 className="animate-spin" aria-hidden /> : <ExternalLink aria-hidden />}
                  Open
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p aria-live="polite" className="text-sm text-destructive">
        {error}
      </p>
    </div>
  );
}
