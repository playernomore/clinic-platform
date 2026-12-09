"use client";

import { useState, useTransition } from "react";
import { Download, FileUp, Loader2, Upload } from "lucide-react";

import { importCsvAction } from "@/app/admin/(panel)/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  IMPORT_ERROR_LABEL,
  IMPORT_LIMITS,
  IMPORT_TEMPLATES,
  mapCsv,
  type ImportKind,
  type ImportReport,
} from "@/lib/import/rules";

/**
 * Paper-to-Cloud encoding (020): the team fills the template in a
 * spreadsheet, saves as CSV, checks it here (dry run), then imports.
 */
export function ImportControl({ clinicId, hasDispensary }: { clinicId: string; hasDispensary: boolean }) {
  const [kind, setKind] = useState<ImportKind>("patients");
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [pending, startTransition] = useTransition();

  function reset(next: ImportKind) {
    setKind(next);
    setRows(null);
    setFileName(null);
    setReport(null);
    setError(null);
    setNotice(null);
  }

  async function pick(file: File | undefined) {
    setReport(null);
    setError(null);
    setNotice(null);
    setRows(null);
    setFileName(file?.name ?? null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError("The file is over 5 MB. Split it into smaller files.");
    const mapped = mapCsv(kind, await file.text());
    if (!mapped.ok) return setError(mapped.error);
    setRows(mapped.rows);
    if (mapped.ignored.length) setNotice(`Ignored columns: ${mapped.ignored.join(", ")}.`);
  }

  function run(dryRun: boolean) {
    if (!rows) return;
    startTransition(async () => {
      const result = await importCsvAction(clinicId, kind, rows, dryRun);
      if (result.ok) {
        setReport(result.report);
        setError(null);
        if (!dryRun) setRows(null);
      } else setError(result.message);
    });
  }

  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(IMPORT_TEMPLATES[kind])}`;
  const checked = report?.dryRun && rows;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="import-kind">What to import</Label>
          <NativeSelect id="import-kind" value={kind} onChange={(e) => reset(e.target.value as ImportKind)}>
            <option value="patients">Patients</option>
            <option value="medicines">Medicine stock & prices</option>
          </NativeSelect>
        </div>
        <a href={template} download={`veltycare-${kind}-template.csv`} className="inline-flex items-center gap-1.5 text-sm underline underline-offset-4">
          <Download className="size-4" aria-hidden /> Download the {kind === "patients" ? "patient" : "medicine"} template
        </a>
      </div>
      {kind === "medicines" && !hasDispensary && (
        <p className="text-sm text-amber-700">This clinic has no Dispensary add-on yet. Apply it first.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {kind === "patients"
          ? "Dates as YYYY-MM-DD, sex M or F, PH mobile numbers. Patients already in the clinic (same name and the same mobile or birth date) are skipped."
          : "One row per batch. Expiry as YYYY-MM-DD and after today. Senior/PWD eligible: yes or no (blank = yes)."}{" "}
        Up to {IMPORT_LIMITS[kind].toLocaleString("en-PH")} rows per file.
      </p>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed p-3 text-sm hover:bg-muted/40">
        <FileUp className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1 truncate">{fileName ?? "Choose a .csv file"}</span>
        <input
          key={kind}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </label>
      {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {rows && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => run(true)} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Check {rows.length.toLocaleString("en-PH")} rows
          </Button>
          {checked && report.inserted > 0 && (
            <Button type="button" size="sm" onClick={() => run(false)} disabled={pending}>
              <Upload aria-hidden /> Import {report.inserted.toLocaleString("en-PH")} rows
            </Button>
          )}
        </div>
      )}
      {report && (
        <div aria-live="polite" className="space-y-2 rounded-lg border p-3 text-sm">
          <p className="font-medium">
            {report.dryRun ? "Check: " : "Imported: "}
            {report.inserted.toLocaleString("en-PH")} {report.dryRun ? "ready to import" : "added"}
            {report.skipped ? `, ${report.skipped} duplicates skipped` : ""}
            {report.errors.length ? `, ${report.errors.length} with problems` : ""}.
          </p>
          {report.errors.length > 0 && (
            <ul className="max-h-48 space-y-0.5 overflow-y-auto text-destructive">
              {report.errors.slice(0, 100).map((item) => (
                <li key={item.row}>
                  Line {item.row + 1}: {IMPORT_ERROR_LABEL[item.error] ?? item.error}
                </li>
              ))}
              {report.errors.length > 100 && <li>…and {report.errors.length - 100} more.</li>}
            </ul>
          )}
          {report.dryRun && report.errors.length > 0 && (
            <p className="text-xs text-muted-foreground">Rows with problems are left out. Fix them in the file and check again, or import the rest now.</p>
          )}
        </div>
      )}
    </div>
  );
}
