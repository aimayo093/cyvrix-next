"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, CheckCheck, CircleUserRound, LogOut, Palette, Settings, ShieldCheck, Trash2, X } from "lucide-react";
import { clearAllNotifications, dismissNotification, markAllNotificationsRead } from "@/lib/admin-actions";

export type AdminIdentity = {
  name: string | null;
  email: string;
  role: string;
};

export type AdminNotification = {
  id: string;
  title: string;
  body: string | null;
  createdAt: string;
  read: boolean;
};

/** "Paul Iyangbe" to "PI"; falls back to the email when no name is set. */
function initialsFor(identity: AdminIdentity): string {
  const source = identity.name?.trim() || identity.email;
  const words = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = words.slice(0, 2).map((word) => word[0]).join("");
  return (letters || source.slice(0, 2)).toUpperCase();
}

/** "SUPER_ADMIN" to "Super admin". */
function readableRole(role: string): string {
  const spaced = role.replace(/_/g, " ").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function relativeTime(iso: string, now: number | null): string {
  if (now === null) return "";
  const seconds = Math.round((now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return "just now";

  const units: Array<[number, string]> = [
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.35, "week"],
  ];

  let value = seconds / 60;
  let unit = "minute";
  for (let index = 1; index < units.length; index += 1) {
    if (value < units[index][0]) break;
    value /= units[index][0];
    unit = units[index][1];
  }

  const rounded = Math.round(value);
  return `${rounded} ${unit}${rounded === 1 ? "" : "s"} ago`;
}

/** Closes the menu on outside click and on Escape. */
function useDismissable(onDismiss: () => void) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) onDismiss();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onDismiss();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onDismiss]);

  return ref;
}

/**
 * The bell as it appears before the notifications query returns.
 *
 * Rendered rather than nothing, so the control never disappears from the header
 * while data is in flight. It carries no unread indicator because at that point
 * the count is genuinely unknown, and a dot shown on spec would be the same
 * fabricated status the real bell was fixed to stop showing.
 */
export function AdminNotificationsButtonFallback() {
  return (
    <button
      type="button"
      disabled
      aria-label="Notifications, loading"
      className="rounded-lg p-2 text-[var(--admin-muted)]"
    >
      <Bell className="h-4 w-4" />
    </button>
  );
}

/**
 * Notification bell.
 *
 * The unread dot is driven by the actual notification rows. It previously
 * rendered unconditionally, so the header always claimed unread items even
 * though nothing had ever been created.
 */
export function AdminNotificationsMenu({
  notifications,
  unreadCount,
}: {
  notifications: AdminNotification[];
  /** null when the count could not be read: no badge, and no claim of "none". */
  unreadCount: number | null;
}) {
  // The clock is read in the click handler rather than during render: render
  // has to stay pure, and the time the panel was opened is the right reference
  // point for "3 hours ago" anyway.
  const [openedAt, setOpenedAt] = React.useState<number | null>(null);
  const open = openedAt !== null;
  const close = React.useCallback(() => setOpenedAt(null), []);
  const ref = useDismissable(close);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpenedAt((previous) => (previous === null ? Date.now() : null))}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={
          unreadCount === null
            ? "Notifications"
            : unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications, none unread"
        }
        className="relative rounded-lg p-2 text-[var(--admin-muted)] transition-colors hover:bg-[var(--admin-surface-2)] hover:text-[var(--admin-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
      >
        <Bell className="h-4 w-4" />
        {unreadCount !== null && unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-black leading-none text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-[var(--admin-border)] px-4 py-3">
            <p className="text-xs font-black uppercase tracking-widest text-[var(--admin-muted)]">Notifications</p>
            {unreadCount !== null && unreadCount > 0 && (
              <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-700">
                {unreadCount} unread
              </span>
            )}
          </div>

          {notifications.length > 0 && (
            <div className="flex items-center justify-end gap-1 border-b border-[var(--admin-border)] px-2 py-1.5">
              {unreadCount !== 0 && (
                <form action={markAllNotificationsRead}>
                  <button
                    type="submit"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-[var(--admin-accent-strong)] hover:bg-[var(--admin-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark all read
                  </button>
                </form>
              )}
              <form action={clearAllNotifications}>
                <button
                  type="submit"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-[var(--admin-muted)] hover:bg-[var(--admin-surface-2)] hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear all
                </button>
              </form>
            </div>
          )}

          {notifications.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <ShieldCheck className="mx-auto h-6 w-6 text-[var(--admin-muted)]" />
              <p className="mt-3 text-sm font-semibold text-[var(--admin-muted)]">Nothing to report.</p>
              <p className="mt-1 text-xs font-medium leading-relaxed text-[var(--admin-muted)]">
                Security scans and system alerts appear here when they have something to say.
              </p>
            </div>
          ) : (
            <ul className="max-h-96 divide-y divide-[var(--admin-border)] overflow-y-auto">
              {notifications.map((notification) => (
                <li
                  key={notification.id}
                  className={`px-4 py-3 ${notification.read ? "" : "bg-[var(--admin-surface-2)]"}`}
                >
                  <div className="flex items-start gap-2.5">
                    {!notification.read && (
                      <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--admin-accent)]" />
                    )}
                    <div className={`min-w-0 flex-1 ${notification.read ? "pl-4" : ""}`}>
                      <p className="text-sm font-bold leading-snug text-[var(--admin-text)]">{notification.title}</p>
                      {notification.body && (
                        <p className="mt-1 text-xs font-medium leading-relaxed text-[var(--admin-muted)]">
                          {notification.body}
                        </p>
                      )}
                      <p className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--admin-muted)]">
                        {relativeTime(notification.createdAt, openedAt)}
                      </p>
                    </div>
                    <form action={dismissNotification} className="shrink-0">
                      <input type="hidden" name="id" value={notification.id} />
                      <button
                        type="submit"
                        aria-label={`Dismiss: ${notification.title}`}
                        className="-mr-1 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--admin-muted)] hover:bg-[var(--admin-surface-2)] hover:text-[var(--admin-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <Link
            href="/admin/security-center"
            onClick={close}
            className="block border-t border-[var(--admin-border)] px-4 py-3 text-center text-xs font-black text-[var(--admin-accent-strong)] transition-colors hover:bg-[var(--admin-surface-2)]"
          >
            Open Security Center
          </Link>
        </div>
      )}
    </div>
  );
}

/**
 * Account menu.
 *
 * Replaces a hardcoded "AD" avatar that showed the same two letters whoever
 * was signed in, and was not interactive at all.
 */
export function AdminAccountMenu({ identity }: { identity: AdminIdentity }) {
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  const ref = useDismissable(close);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${identity.name || identity.email}`}
        className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--admin-accent)] text-[10px] font-black text-[var(--admin-accent-contrast)] transition-shadow hover:ring-2 hover:ring-[var(--admin-accent)]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
      >
        {initialsFor(identity)}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-xl"
        >
          <div className="border-b border-[var(--admin-border)] px-4 py-3">
            <p className="truncate text-sm font-black text-[var(--admin-text)]">
              {identity.name || "Signed in"}
            </p>
            <p className="mt-0.5 truncate text-xs font-medium text-[var(--admin-muted)]">{identity.email}</p>
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[var(--admin-surface-2)] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[var(--admin-muted)]">
              <ShieldCheck className="h-3 w-3" />
              {readableRole(identity.role)}
            </span>
          </div>

          <div className="py-1">
            <Link
              href="/admin/profile"
              onClick={close}
              className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-[var(--admin-text)] transition-colors hover:bg-[var(--admin-surface-2)] hover:text-[var(--admin-text)]"
            >
              <CircleUserRound className="h-4 w-4 text-[var(--admin-muted)]" />
              Your profile
            </Link>
            <Link
              href="/admin/appearance"
              onClick={close}
              className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-[var(--admin-text)] transition-colors hover:bg-[var(--admin-surface-2)] hover:text-[var(--admin-text)]"
            >
              <Palette className="h-4 w-4 text-[var(--admin-muted)]" />
              Appearance
            </Link>
            <Link
              href="/admin/settings"
              onClick={close}
              className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-[var(--admin-text)] transition-colors hover:bg-[var(--admin-surface-2)] hover:text-[var(--admin-text)]"
            >
              <Settings className="h-4 w-4 text-[var(--admin-muted)]" />
              Settings
            </Link>
          </div>

          <form action="/api/auth/logout" method="POST" className="border-t border-[var(--admin-border)]">
            <button
              type="submit"
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-[var(--admin-text)] transition-colors hover:bg-rose-50 hover:text-rose-700"
            >
              <LogOut className="h-4 w-4 text-[var(--admin-muted)]" />
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
