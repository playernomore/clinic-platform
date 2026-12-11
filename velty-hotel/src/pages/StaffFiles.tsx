import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { canRemove, chatTitle, fileBadge, formatBytes, isPreviewableImage, manilaDay, type StaffFileRow } from "../lib/chat";
import { deleteStaffFile, openStaffFile, STAFF_FILE_ACCEPT, uploadStaffFile } from "../lib/staffFiles";
import { useChatDirectory, useChatOverview } from "../lib/useChat";
import { StaffNav } from "../components/StaffNav";
import type { StaffContext } from "../components/StaffGate";

type Scope = "shared" | "all";

/**
 * `/files`: the property's shared files (SOPs, rosters, price lists, forms)
 * plus, on "All files", everything shared in chats this person can see.
 */
export function StaffFiles(ctx: StaffContext) {
  const { supabase, property, session, role } = ctx;
  const me = session.user.id;
  const token = session.access_token;
  const overview = useChatOverview(supabase, property.id);
  const { people } = useChatDirectory(supabase, property.id);
  const names = useMemo(() => new Map(people.map((p) => [p.user_id, p.display_name])), [people]);
  const chatNames = useMemo(() => new Map(overview.rows.map((r) => [r.channel_id, chatTitle(r, me, names)])), [overview.rows, me, names]);

  const [files, setFiles] = useState<StaffFileRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [scope, setScope] = useState<Scope>("shared");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchFiles = useCallback(() => {
    let q = supabase
      .from("staff_files")
      .select("id, property_id, channel_id, file_name, mime_type, size_bytes, uploaded_by, created_at")
      .eq("property_id", property.id)
      .order("created_at", { ascending: false })
      .limit(500);
    if (scope === "shared") q = q.is("channel_id", null);
    return q;
  }, [supabase, property.id, scope]);
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchFiles>>) => {
    if (error) setStatus({ tone: "error", text: error.message });
    else {
      setFiles((data ?? []) as StaffFileRow[]);
      setLoaded(true);
    }
  }, []);
  const load = useCallback(async () => apply(await fetchFiles()), [apply, fetchFiles]);

  useEffect(() => {
    fetchFiles().then(apply);
    const channel = supabase
      .channel(`staff-files-${property.id}-${scope}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_files", filter: `property_id=eq.${property.id}` }, () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void load(), 250);
      })
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [supabase, property.id, scope, fetchFiles, apply, load]);

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    try {
      for (const file of Array.from(list)) {
        setStatus({ tone: "info", text: `Uploading ${file.name}…` });
        await uploadStaffFile(token, file, null);
      }
      setStatus(null);
      await load();
    } catch (err) {
      setStatus({ tone: "error", text: (err as Error).message });
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  async function remove(file: StaffFileRow) {
    setConfirmId(null);
    try {
      await deleteStaffFile(token, file.id);
      await load();
    } catch (err) {
      setStatus({ tone: "error", text: (err as Error).message });
    }
  }

  const needle = query.trim().toLowerCase();
  const shown = needle ? files.filter((f) => f.file_name.toLowerCase().includes(needle) || (names.get(f.uploaded_by ?? "") ?? "").toLowerCase().includes(needle)) : files;

  return (
    <div className="flex min-h-dvh flex-col bg-stone-50">
      <StaffNav ctx={ctx} current="files" unread={overview.unreadTotal} />
      <main className="mx-auto w-full max-w-3xl flex-1 p-3 md:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-white p-1 ring-1 ring-stone-200">
            {(["shared", "all"] as Scope[]).map((s) => (
              <button
                key={s}
                className={`rounded-md px-3 py-1.5 text-sm font-semibold ${scope === s ? "bg-brand-700 text-white" : "text-stone-600"}`}
                onClick={() => setScope(s)}
              >
                {s === "shared" ? "Shared files" : "All, incl. chats"}
              </button>
            ))}
          </div>
          <input className="input min-w-40 flex-1" placeholder="Search by file or person" value={query} onChange={(e) => setQuery(e.target.value)} />
          <input ref={input} type="file" multiple accept={STAFF_FILE_ACCEPT} className="hidden" onChange={(e) => upload(e.target.files)} />
          <button className="btn-primary" onClick={() => input.current?.click()}>Upload</button>
        </div>
        <p className="mt-2 text-xs text-stone-500">
          Every staff member at {property.name} can open shared files. Photos, PDF, Word, Excel, PowerPoint, text and CSV, up to 20 MB each.
        </p>
        {status && <p className={`mt-3 rounded-lg p-3 text-sm ${status.tone === "error" ? "bg-red-50 text-red-800" : "bg-brand-50 text-brand-900"}`}>{status.text}</p>}

        {!loaded && <p className="mt-6 text-sm text-stone-500">Loading files…</p>}
        {loaded && shown.length === 0 && (
          <p className="mt-10 text-center text-sm text-stone-400">{needle ? "No files match." : "No files yet. Upload SOPs, rosters, price lists or forms for the team."}</p>
        )}
        <ul className="mt-4 divide-y divide-stone-200 overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200">
          {shown.map((f) => (
            <li key={f.id} className="flex items-center gap-3 p-3">
              <span className="w-10 shrink-0 rounded-md bg-brand-700 py-1.5 text-center text-[10px] font-bold text-white">{fileBadge(f.mime_type)}</span>
              <button
                className="min-w-0 flex-1 text-left"
                onClick={() => openStaffFile(token, f.id, f.file_name, !(isPreviewableImage(f.mime_type) || f.mime_type === "application/pdf"))}
              >
                <span className="block truncate font-medium hover:underline">{f.file_name}</span>
                <span className="block truncate text-xs text-stone-500">
                  {formatBytes(f.size_bytes)} · {names.get(f.uploaded_by ?? "") ?? "Former staff"} · {manilaDay(f.created_at)}
                  {f.channel_id && ` · in ${chatNames.get(f.channel_id) ?? "a chat"}`}
                </span>
              </button>
              <button className="btn-secondary px-3" onClick={() => openStaffFile(token, f.id, f.file_name, true)} aria-label={`Download ${f.file_name}`}>
                ↓
              </button>
              {canRemove(f.uploaded_by, me, role) &&
                (confirmId === f.id ? (
                  <span className="flex gap-1">
                    <button className="btn-danger px-3" onClick={() => remove(f)}>Remove</button>
                    <button className="btn-secondary px-3" onClick={() => setConfirmId(null)}>Keep</button>
                  </span>
                ) : (
                  <button className="btn-secondary px-3 text-stone-500" onClick={() => setConfirmId(f.id)} aria-label={`Remove ${f.file_name}`}>
                    ✕
                  </button>
                ))}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
