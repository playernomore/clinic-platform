import { navigate } from "../lib/router";
import { useChatOverview } from "../lib/useChat";
import type { StaffContext } from "./StaffGate";

type Section = "frontdesk" | "housekeeping" | "chat" | "files" | "billing";

/** Top bar for the staff chat and files screens, with links back to the boards. */
export function StaffNav({ ctx, current, unread }: { ctx: StaffContext; current: Section; unread?: number }) {
  const { property, role, supabase, session } = ctx;
  const links: { id: Section; label: string; path: string; show: boolean }[] = [
    { id: "frontdesk", label: "Front desk", path: "/frontdesk", show: role !== "housekeeping" },
    { id: "housekeeping", label: "Housekeeping", path: "/frontdesk/housekeeping", show: true },
    { id: "chat", label: "Chat", path: "/frontdesk/chat", show: true },
    { id: "files", label: "Files", path: "/frontdesk/files", show: true },
    { id: "billing", label: "Billing", path: "/frontdesk/billing", show: role === "owner" },
  ];
  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-stone-200 bg-white px-3 py-2">
      <div className="w-full min-w-0 pr-2 md:mr-auto md:w-auto">
        <p className="truncate text-xs font-semibold uppercase tracking-wide text-brand-700">{property.name}</p>
        <h1 className="text-base font-bold">{current === "chat" ? "Staff chat" : current === "files" ? "Shared files" : current === "billing" ? "Billing" : "Staff"}</h1>
      </div>
      <nav className="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 pt-1 md:flex-none">
      {links
        .filter((l) => l.show)
        .map((l) => (
          <button
            key={l.id}
            className={`relative shrink-0 rounded-lg px-3 py-2 text-sm font-semibold ${l.id === current ? "bg-brand-50 text-brand-900" : "text-stone-600 hover:bg-stone-100"}`}
            onClick={() => l.id !== current && navigate(l.path)}
          >
            {l.label}
            {l.id === "chat" && !!unread && <UnreadDot count={unread} />}
          </button>
        ))}
      <button className="shrink-0 rounded-lg px-3 py-2 text-sm text-stone-500 hover:bg-stone-100" onClick={() => supabase.auth.signOut()} title={session.user.email ?? ""}>
        Sign out
      </button>
      </nav>
    </header>
  );
}

function UnreadDot({ count }: { count: number }) {
  return (
    <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1.5 text-center text-[10px] font-bold leading-5 text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** "Chat" button with a live unread badge, for the front desk and housekeeping headers. */
export function ChatShortcut({ ctx }: { ctx: StaffContext }) {
  const { unreadTotal } = useChatOverview(ctx.supabase, ctx.property.id);
  return (
    <>
      <button className="btn-secondary relative" onClick={() => navigate("/frontdesk/chat")}>
        Chat
        {unreadTotal > 0 && <UnreadDot count={unreadTotal} />}
      </button>
      <button className="btn-secondary" onClick={() => navigate("/frontdesk/files")}>Files</button>
    </>
  );
}
