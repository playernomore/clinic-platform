"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessagesSquare, BarChart3, LayoutDashboard, ListOrdered, Pill, Receipt, Settings, Video, Wallet, Users } from "lucide-react";

import { cn } from "@/lib/utils";
import { useChatUnread, type ChatNavState } from "@/components/chat/use-chat-unread";

const LINKS = [
  { href: "/app", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/app/queue", label: "Queue", icon: ListOrdered, exact: false },
  { href: "/app/patients", label: "Patients", icon: Users, exact: false },
  { href: "/app/billing", label: "Billing", icon: Receipt, exact: false },
];

/** Owners and doctors (reports include fee totals). Rx & certs now sits in Settings (032). */
const CLINICIAN_LINKS = [{ href: "/app/reports", label: "Reports", icon: BarChart3, exact: false }];

/**
 * 032: Website, Staff, Audit log, Privacy, Backup and Add-ons moved into one Settings area
 * (its own menu), so Subscription is no longer cut off at the end of this bar.
 */
const OWNER_LINKS = [{ href: "/app/subscription", label: "Subscription", icon: Wallet, exact: false }];

/** Everyone: Settings (owners get every page; others their profile and the add-on list). */
const SETTINGS_LINK = { href: "/app/settings", label: "Settings", icon: Settings, exact: false };

/** owner: adds Subscription; Settings holds website, staff, audit log, privacy, backup and add-ons. */
export function AppNav({
  owner = false,
  clinician = false,
  dispensary = false,
  video = false,
  chat = null,
}: {
  owner?: boolean;
  clinician?: boolean;
  /** 018: the In-Clinic Dispensary add-on is active. */
  dispensary?: boolean;
  /** 035: video consults (included, the add-on, or the owner's preview). */
  video?: boolean;
  /** 027: staff chat is on (Package B/C or the add-on), with the unread count. */
  chat?: ChatNavState | null;
}) {
  const unread = useChatUnread(chat);
  return (
    <NavLinks
      pathname={usePathname()}
      owner={owner}
      clinician={clinician}
      dispensary={dispensary}
      video={video}
      chatUnread={chat ? unread : null}
    />
  );
}

/** Same links without the active state, while the pathname streams in. */
export function AppNavFallback() {
  return <NavLinks pathname={null} owner={false} clinician={false} dispensary={false} video={false} chatUnread={null} />;
}

function NavLinks({
  pathname,
  owner,
  clinician,
  dispensary,
  video,
  chatUnread,
}: {
  pathname: string | null;
  owner: boolean;
  clinician: boolean;
  dispensary: boolean;
  video: boolean;
  /** null: chat is off (no link). */
  chatUnread: number | null;
}) {
  const links = [
    ...LINKS,
    ...(video ? [{ href: "/app/video", label: "Video", icon: Video, exact: false }] : []),
    ...(chatUnread !== null ? [{ href: "/app/chat", label: "Chat", icon: MessagesSquare, exact: false }] : []),
    ...(dispensary ? [{ href: "/app/dispensary", label: "Dispensary", icon: Pill, exact: false }] : []),
    ...(clinician ? CLINICIAN_LINKS : []),
    ...(owner ? OWNER_LINKS : []),
    SETTINGS_LINK,
  ];
  return (
    <nav aria-label="Clinic app" className="flex gap-1 overflow-x-auto">
      {links.map(({ href, label, icon: Icon, exact }) => {
        const active = !!pathname && (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground",
              active && "bg-accent text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
            {href === "/app/chat" && !!chatUnread && (
              <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] leading-5 font-semibold text-primary-foreground">
                {chatUnread > 99 ? "99+" : chatUnread}
                <span className="sr-only"> unread</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
