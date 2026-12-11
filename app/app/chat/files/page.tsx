import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Download, ExternalLink, FileSpreadsheet, FileText, Image as ImageIcon, Search, UserRound } from "lucide-react";

import { SaveToChart } from "@/components/chat/save-to-chart";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { chatEnabled, listSharedFiles } from "@/lib/chat/data";
import type { SharedFile } from "@/lib/chat/types";
import { formatManilaDate, formatManilaTime } from "@/lib/format";
import { formatBytes } from "@/lib/records/rules";
import { requireStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export const metadata: Metadata = { title: "Shared files" };

export default function SharedFilesPage({ searchParams }: PageProps<"/app/chat/files">) {
  return (
    <div className="space-y-4">
      <Link href="/app/chat" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Back to chat
      </Link>
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Shared files</h1>
        <p className="mt-1 text-muted-foreground">Every file shared in the conversations you are part of.</p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading files…</p>}>
        <Files searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const TYPES = [
  { value: "", label: "All" },
  { value: "pdf", label: "PDF" },
  { value: "image", label: "Images" },
  { value: "office", label: "Word & Excel" },
] as const;

function matchesType(file: SharedFile, type: string): boolean {
  if (type === "pdf") return file.file.mime === "application/pdf";
  if (type === "image") return file.file.isImage;
  if (type === "office") return /word|excel|sheet|officedocument|msword/.test(file.file.mime);
  return true;
}

async function Files({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, ctx] = await Promise.all([searchParams, requireStaffContext()]);
  if (!chatEnabled(ctx)) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm">
          Staff chat is not on for this clinic.{" "}
          <Link href="/app/chat" className="font-medium underline underline-offset-4">
            See what it does
          </Link>
        </CardContent>
      </Card>
    );
  }
  const q = typeof params.q === "string" ? params.q.slice(0, 80) : "";
  const type = typeof params.type === "string" && TYPES.some((item) => item.value === params.type) ? params.type : "";
  const files = (await listSharedFiles(ctx, q, currentTime())).filter((file) => matchesType(file, type));

  return (
    <div className="space-y-4">
      <form method="get" className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
          <label htmlFor="files-q" className="sr-only">
            Search file names
          </label>
          <Input id="files-q" name="q" defaultValue={q} placeholder="Search file names" className="pl-8" />
        </div>
        {type && <input type="hidden" name="type" value={type} />}
        <Button type="submit" variant="outline">
          Search
        </Button>
        <div className="flex flex-wrap gap-1" role="group" aria-label="File type">
          {TYPES.map((item) => {
            const search = new URLSearchParams();
            if (q) search.set("q", q);
            if (item.value) search.set("type", item.value);
            const href = `/app/chat/files${search.size ? `?${search}` : ""}`;
            return (
              <Button key={item.value} asChild size="sm" variant={type === item.value ? "secondary" : "ghost"}>
                <Link href={href} aria-current={type === item.value ? "page" : undefined}>
                  {item.label}
                </Link>
              </Button>
            );
          })}
        </div>
      </form>

      {files.length === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            {q || type ? "No files match." : "No files shared yet. Attach one with the paperclip in any conversation."}
          </CardContent>
        </Card>
      ) : (
        <Card className="py-0">
          <ul className="divide-y">
            {files.map((item) => {
              const Icon = item.file.isImage ? ImageIcon : /sheet|excel/.test(item.file.mime) ? FileSpreadsheet : FileText;
              const href = `/api/chat/files/${item.messageId}`;
              return (
                <li key={item.messageId} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                  <Icon className="size-8 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.file.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatBytes(item.file.size)} · {item.senderName} in{" "}
                      <Link href={`/app/chat/${item.roomId}`} className="underline-offset-4 hover:underline">
                        {item.roomLabel}
                      </Link>{" "}
                      · {formatManilaDate(item.createdAt)} {formatManilaTime(item.createdAt)}
                    </p>
                    {item.patient && (
                      <Link
                        href={`/app/patients/${item.patient.id}`}
                        className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium hover:bg-accent"
                      >
                        <UserRound className="size-3" aria-hidden /> {item.patient.name}
                      </Link>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.file.chartable && (
                      <SaveToChart messageId={item.messageId} fileName={item.file.name} isImage={item.file.isImage} taggedPatient={item.patient} />
                    )}
                    <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
                      <a href={`${href}?mode=open`} target="_blank" rel="noreferrer">
                        <ExternalLink aria-hidden /> Open
                      </a>
                    </Button>
                    <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
                      <a href={`${href}?mode=download`}>
                        <Download aria-hidden /> Download
                      </a>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
