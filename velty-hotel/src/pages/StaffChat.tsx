import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { rpcMessage } from "../lib/api";
import {
  audienceLabel,
  canRemove,
  chatTitle,
  dayLabel,
  fileBadge,
  formatBytes,
  groupByDay,
  isPreviewableImage,
  ROLE_LABEL,
  timeLabel,
  type ChatMessage,
  type ChatOverviewRow,
  type StaffRoleName,
} from "../lib/chat";
import { deleteStaffFile, openStaffFile, STAFF_FILE_ACCEPT, uploadStaffFile, useStaffFileUrl } from "../lib/staffFiles";
import { useChatDirectory, useChatMessages, useChatOverview } from "../lib/useChat";
import { StaffNav } from "../components/StaffNav";
import type { StaffContext } from "../components/StaffGate";

const ALL_ROLES: StaffRoleName[] = ["owner", "manager", "frontdesk", "housekeeping"];

/** `/chat`: staff-only messaging. Department channels plus one-to-one messages, with photos and files. */
export function StaffChat(ctx: StaffContext) {
  const { supabase, property, session, role } = ctx;
  const me = session.user.id;
  const overview = useChatOverview(supabase, property.id);
  const directory = useChatDirectory(supabase, property.id);
  const names = useMemo(() => new Map(directory.people.map((p) => [p.user_id, p.display_name])), [directory.people]);
  const [chosenId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("c"));
  // On a wide screen the first channel opens straight away; on a phone the list shows first.
  const [wide] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const selectedId = chosenId ?? (wide ? overview.rows[0]?.channel_id ?? null : null);
  const [panel, setPanel] = useState<"none" | "dm" | "channel" | "profile">("none");
  const [listError, setListError] = useState<string | null>(null);

  const selected = overview.rows.find((r) => r.channel_id === selectedId) ?? null;
  const channels = overview.rows.filter((r) => r.kind === "channel");
  const directs = overview.rows.filter((r) => r.kind === "direct").sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));

  async function openDirect(userId: string) {
    const { data, error } = await supabase.rpc("open_direct_chat", { p_property_id: property.id, p_other_user_id: userId });
    if (error) {
      setListError(error.message === "not_staff" ? "That person is no longer staff here." : rpcMessage(error));
      return;
    }
    setListError(null);
    setPanel("none");
    await overview.reload();
    setSelectedId(data as string);
  }

  return (
    <div className="flex h-dvh flex-col bg-stone-50">
      <StaffNav ctx={ctx} current="chat" unread={overview.unreadTotal} />
      <div className="flex min-h-0 flex-1">
        {/* Chat list */}
        <aside className={`${selected ? "hidden md:flex" : "flex"} w-full flex-col border-r border-stone-200 bg-white md:w-72`}>
          <div className="flex-1 overflow-y-auto p-3">
            {(overview.error || listError) && <p className="mb-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">{overview.error ?? listError}</p>}
            {!overview.loaded && !overview.error && <p className="p-2 text-sm text-stone-500">Loading chats…</p>}
            <SectionTitle
              title="Channels"
              action={role === "owner" || role === "manager" ? { label: "+ New", onClick: () => setPanel(panel === "channel" ? "none" : "channel") } : undefined}
            />
            {panel === "channel" && (
              <NewChannelForm
                onCancel={() => setPanel("none")}
                onCreate={async (name, roles) => {
                  const { data, error } = await supabase.rpc("create_chat_channel", { p_property_id: property.id, p_name: name, p_roles: roles });
                  if (error) return error.message === "channel_exists" ? "There's already a channel with that name." : rpcMessage(error);
                  setPanel("none");
                  await overview.reload();
                  setSelectedId(data as string);
                  return null;
                }}
              />
            )}
            <ul className="mb-4">
              {channels.map((r) => (
                <ChatListItem key={r.channel_id} row={r} title={chatTitle(r, me, names)} active={r.channel_id === selectedId} onClick={() => setSelectedId(r.channel_id)} />
              ))}
            </ul>
            <SectionTitle title="Direct messages" action={{ label: "+ New", onClick: () => setPanel(panel === "dm" ? "none" : "dm") }} />
            {panel === "dm" && (
              <ul className="mb-2 rounded-lg border border-stone-200 p-1">
                {directory.people.filter((p) => p.user_id !== me).map((p) => (
                  <li key={p.user_id}>
                    <button className="flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-sm hover:bg-stone-100" onClick={() => openDirect(p.user_id)}>
                      <span className="font-medium">{p.display_name}</span>
                      <span className="text-xs text-stone-500">{ROLE_LABEL[p.role]}</span>
                    </button>
                  </li>
                ))}
                {directory.people.length <= 1 && <li className="px-2 py-2 text-sm text-stone-500">No other staff yet.</li>}
              </ul>
            )}
            <ul>
              {directs.map((r) => (
                <ChatListItem key={r.channel_id} row={r} title={chatTitle(r, me, names)} active={r.channel_id === selectedId} onClick={() => setSelectedId(r.channel_id)} />
              ))}
              {overview.loaded && directs.length === 0 && panel !== "dm" && <li className="px-2 py-1 text-sm text-stone-400">No direct messages yet.</li>}
            </ul>
          </div>
          <div className="border-t border-stone-200 p-3">
            {panel === "profile" ? (
              <DisplayNameForm
                initial={names.get(me) ?? ""}
                onCancel={() => setPanel("none")}
                onSave={async (name) => {
                  const { error } = await supabase.rpc("set_my_display_name", { p_property_id: property.id, p_name: name });
                  if (error) return rpcMessage(error);
                  setPanel("none");
                  await directory.reload();
                  return null;
                }}
              />
            ) : (
              <button className="w-full text-left text-sm text-stone-600 hover:underline" onClick={() => setPanel("profile")}>
                You appear as <span className="font-semibold">{names.get(me) ?? "…"}</span> · Change
              </button>
            )}
          </div>
        </aside>

        {/* Conversation */}
        {selected ? (
          <Conversation key={selected.channel_id} ctx={ctx} chat={selected} title={chatTitle(selected, me, names)} names={names} onBack={() => setSelectedId(null)} onRead={overview.reload} />
        ) : (
          <div className="hidden flex-1 items-center justify-center text-stone-400 md:flex">Pick a chat</div>
        )}
      </div>
    </div>
  );
}

function SectionTitle({ title, action }: { title: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="mb-1 flex items-center justify-between px-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{title}</p>
      {action && (
        <button className="text-xs font-semibold text-brand-700 hover:underline" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}

function ChatListItem({ row, title, active, onClick }: { row: ChatOverviewRow; title: string; active: boolean; onClick: () => void }) {
  return (
    <li>
      <button
        onClick={onClick}
        className={`flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left text-sm md:py-2 ${active ? "bg-brand-50 text-brand-900" : "hover:bg-stone-100"}`}
      >
        <span className="w-4 text-center text-stone-400">{row.kind === "channel" ? (row.allowed_roles ? "🔒" : "#") : "●"}</span>
        <span className={`flex-1 truncate ${row.unread ? "font-bold" : ""}`}>{title}</span>
        {row.unread > 0 && <span className="rounded-full bg-brand-700 px-2 py-0.5 text-xs font-semibold text-white">{row.unread > 99 ? "99+" : row.unread}</span>}
      </button>
    </li>
  );
}

function NewChannelForm({ onCreate, onCancel }: { onCreate: (name: string, roles: StaffRoleName[] | null) => Promise<string | null>; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [everyone, setEveryone] = useState(true);
  const [roles, setRoles] = useState<StaffRoleName[]>(["owner", "manager"]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(await onCreate(name, everyone ? null : roles));
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mb-3 rounded-lg border border-stone-200 p-3">
      <label className="label" htmlFor="channel-name">Channel name</label>
      <input id="channel-name" className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pool & Beach" required />
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Everyone can see it
      </label>
      {!everyone && (
        <div className="mt-2 grid grid-cols-2 gap-1 text-sm">
          {ALL_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={r === "owner" || roles.includes(r)}
                disabled={r === "owner"}
                onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))}
              />
              {ROLE_LABEL[r]}
            </label>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button className="btn-primary flex-1" disabled={busy}>Create</button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function DisplayNameForm({ initial, onSave, onCancel }: { initial: string; onSave: (name: string) => Promise<string | null>; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setError(await onSave(name));
      }}
    >
      <label className="label" htmlFor="display-name">Your name in chat</label>
      <input id="display-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Maria (Housekeeping)" />
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button className="btn-primary flex-1">Save</button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Conversation({
  ctx,
  chat,
  title,
  names,
  onBack,
  onRead,
}: {
  ctx: StaffContext;
  chat: ChatOverviewRow;
  title: string;
  names: Map<string, string>;
  onBack: () => void;
  onRead: () => void;
}) {
  const { supabase, session, role } = ctx;
  const me = session.user.id;
  const token = session.access_token;
  const { messages, loaded, error, reload } = useChatMessages(supabase, chat.channel_id, onRead);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setActionError(null);
    const { error } = await supabase.rpc("send_chat_message", { p_channel_id: chat.channel_id, p_body: body });
    setSending(false);
    if (error) setActionError(error.message === "invalid_message" ? "Messages can be up to 4,000 characters." : rpcMessage(error));
    else {
      setText("");
      await reload();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends on a keyboard; on phones the Send button does.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      void send();
    }
  }

  async function attach(files: FileList | null) {
    if (!files?.length) return;
    setActionError(null);
    const caption = text.trim();
    try {
      for (const [i, file] of Array.from(files).entries()) {
        setUploading(`Sending ${file.name}…`);
        await uploadStaffFile(token, file, chat.channel_id, i === 0 ? caption : undefined);
      }
      setText("");
      await reload();
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setUploading(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function remove(m: ChatMessage) {
    setActionError(null);
    try {
      if (m.file_id) await deleteStaffFile(token, m.file_id);
      else {
        const { error } = await supabase.rpc("delete_chat_message", { p_message_id: m.id });
        if (error) throw new Error(rpcMessage(error));
      }
      await reload();
    } catch (err) {
      setActionError((err as Error).message);
    }
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-stone-200 bg-white px-4 py-2.5">
        <button className="btn-secondary px-3 md:hidden" onClick={onBack} aria-label="Back to chats">←</button>
        <div className="min-w-0">
          <h2 className="truncate font-bold">{chat.kind === "channel" ? `# ${title}` : title}</h2>
          <p className="text-xs text-stone-500">{chat.kind === "channel" ? `Visible to: ${audienceLabel(chat.allowed_roles)}` : "Direct message · only the two of you"}</p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-4 md:px-6">
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!loaded && !error && <p className="text-sm text-stone-500">Loading messages…</p>}
        {loaded && messages.length === 0 && <p className="mt-10 text-center text-sm text-stone-400">No messages yet. Say hello.</p>}
        {groupByDay(messages).map((g) => (
          <div key={g.day}>
            <div className="my-3 text-center text-xs font-semibold text-stone-400">{dayLabel(g.items[0].created_at)}</div>
            {g.items.map((m, i) => {
              const prev = g.items[i - 1];
              const showName = !prev || prev.sender_id !== m.sender_id;
              return (
                <MessageBubble
                  key={m.id}
                  m={m}
                  mine={m.sender_id === me}
                  sender={m.sender_id ? names.get(m.sender_id) ?? "Former staff" : "Former staff"}
                  showName={showName}
                  token={token}
                  canRemove={!m.deleted_at && canRemove(m.sender_id, me, role)}
                  onMediaLoad={() => bottom.current?.scrollIntoView({ block: "end" })}
                  onRemove={() => remove(m)}
                />
              );
            })}
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <form onSubmit={send} className="border-t border-stone-200 bg-white p-2 md:p-3">
        {(actionError || uploading) && (
          <p className={`mb-2 text-sm ${actionError ? "text-red-700" : "text-stone-500"}`}>{actionError ?? uploading}</p>
        )}
        <div className="flex items-end gap-2">
          <input ref={fileInput} type="file" multiple accept={STAFF_FILE_ACCEPT} className="hidden" onChange={(e) => attach(e.target.files)} />
          <button type="button" className="btn-secondary h-11 px-3" onClick={() => fileInput.current?.click()} disabled={!!uploading} aria-label="Attach a photo or file" title="Photo or file (up to 20 MB)">
            📎
          </button>
          <textarea
            className="input max-h-40 min-h-11 flex-1 resize-none"
            rows={1}
            maxLength={4000}
            placeholder={`Message ${chat.kind === "channel" ? `#${title}` : title}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button className="btn-primary h-11" disabled={sending || !text.trim()}>Send</button>
        </div>
      </form>
    </section>
  );
}

function MessageBubble({
  m,
  mine,
  sender,
  showName,
  token,
  canRemove,
  onRemove,
  onMediaLoad,
}: {
  m: ChatMessage;
  mine: boolean;
  sender: string;
  showName: boolean;
  token: string;
  canRemove: boolean;
  onRemove: () => void;
  onMediaLoad: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className={`group mb-1.5 flex flex-col ${mine ? "items-end" : "items-start"}`}>
      {showName && !mine && <p className="mb-0.5 ml-1 mt-2 text-xs font-semibold text-stone-600">{sender}</p>}
      <div className={`flex max-w-[85%] items-end gap-2 md:max-w-[70%] ${mine ? "flex-row-reverse" : ""}`}>
        <div className={`rounded-2xl px-3 py-2 text-sm shadow-sm ${m.deleted_at ? "bg-stone-100 italic text-stone-400" : mine ? "bg-brand-700 text-white" : "bg-white ring-1 ring-stone-200"}`}>
          {m.deleted_at ? (
            <span>{m.file_id ? "File removed" : "Message removed"}</span>
          ) : (
            <>
              {m.file && <FileAttachment file={m.file} token={token} mine={mine} onLoad={onMediaLoad} />}
              {m.file_id && !m.file && <span className="italic opacity-70">File no longer available</span>}
              {m.body && <p className={`whitespace-pre-wrap break-words ${m.file ? "mt-1.5" : ""}`}>{m.body}</p>}
            </>
          )}
          <p className={`mt-0.5 text-[10px] ${mine && !m.deleted_at ? "text-brand-100" : "text-stone-400"}`}>{timeLabel(m.created_at)}</p>
        </div>
        {canRemove &&
          (confirming ? (
            <span className="flex gap-1 text-xs">
              <button type="button" className="font-semibold text-red-700 hover:underline" onClick={onRemove}>Remove</button>
              <button type="button" className="text-stone-500 hover:underline" onClick={() => setConfirming(false)}>Keep</button>
            </span>
          ) : (
            <button
              type="button"
              className="text-xs text-stone-400 opacity-100 hover:text-red-700 md:opacity-0 md:group-hover:opacity-100"
              onClick={() => setConfirming(true)}
              aria-label="Remove message"
            >
              ✕
            </button>
          ))}
      </div>
    </div>
  );
}

function FileAttachment({ file, token, mine, onLoad }: { file: NonNullable<ChatMessage["file"]>; token: string; mine: boolean; onLoad: () => void }) {
  const previewable = isPreviewableImage(file.mime_type);
  const url = useStaffFileUrl(token, previewable ? file.id : null);
  if (previewable) {
    return (
      <button type="button" className="block" onClick={() => openStaffFile(token, file.id, file.file_name)} title={file.file_name}>
        {url ? (
          <img src={url} alt={file.file_name} onLoad={onLoad} className="max-h-64 max-w-full rounded-lg object-cover" />
        ) : (
          <span className="flex h-40 w-56 items-center justify-center rounded-lg bg-stone-200 text-xs text-stone-500">Loading photo…</span>
        )}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => openStaffFile(token, file.id, file.file_name, file.mime_type !== "application/pdf")}
      className={`flex items-center gap-3 rounded-lg p-2 text-left ${mine ? "bg-brand-900/40" : "bg-stone-100"}`}
    >
      <span className={`rounded-md px-1.5 py-1 text-[10px] font-bold ${mine ? "bg-white text-brand-900" : "bg-brand-700 text-white"}`}>{fileBadge(file.mime_type)}</span>
      <span className="min-w-0">
        <span className="block max-w-56 truncate font-medium">{file.file_name}</span>
        <span className={`text-xs ${mine ? "text-brand-100" : "text-stone-500"}`}>{formatBytes(file.size_bytes)} · {file.mime_type === "application/pdf" ? "Open" : "Download"}</span>
      </span>
    </button>
  );
}
