"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Palette, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { AdminAccountMenu, type AdminIdentity } from "@/components/admin/AdminHeaderMenus";
import { AdminCommandBar } from "@/components/admin/AdminCommandBar";
import { AdminSidebar, type BadgeSlots } from "@/components/admin/AdminSidebar";
import type { AdminBrand } from "@/lib/admin-brand";
import { activeNavItem } from "@/lib/admin-nav";
import { useAdminAppearance } from "@/components/admin/appearance/AdminAppearanceProvider";

interface AdminLayoutClientProps {
  children: React.ReactNode;
  identity: AdminIdentity;
  notificationsSlot: React.ReactNode;
  badgeSlots: BadgeSlots;
  brand: AdminBrand;
}

/**
 * The admin frame: a forest sidebar docked from `lg`, an off-canvas drawer
 * below it, a compact workspace bar and a content surface. The sidebar state
 * is a saved appearance preference, so it survives reloads and belongs to the
 * signed-in user in this browser.
 */
export function AdminLayoutClient({ children, identity, notificationsSlot, badgeSlots, brand }: AdminLayoutClientProps) {
  const pathname = usePathname();
  const active = activeNavItem(pathname);
  const { preferences, setPreferences, saveSidebarCollapsed } = useAdminAppearance();
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const menuButtonRef = React.useRef<HTMLButtonElement>(null);
  const firstDrawerLinkRef = React.useRef<HTMLAnchorElement>(null);
  const wasOpen = React.useRef(false);
  const collapsed = preferences.sidebarCollapsed;

  // Navigating closes the drawer.
  React.useEffect(() => {
    const close = window.setTimeout(() => setDrawerOpen(false), 0);
    return () => window.clearTimeout(close);
  }, [pathname]);

  // The drawer is hidden from lg up. If the window widens while it is open,
  // close it: otherwise <main> stays inert with no visible way to close it.
  React.useEffect(() => {
    if (!drawerOpen) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (desktop.matches) setDrawerOpen(false);
    };
    onChange();
    desktop.addEventListener("change", onChange);
    return () => desktop.removeEventListener("change", onChange);
  }, [drawerOpen]);

  // Focus moves into the drawer when it opens and back to the button when it
  // closes; Escape closes it, and Tab cycles inside it rather than leaving.
  React.useEffect(() => {
    if (drawerOpen) {
      firstDrawerLinkRef.current?.focus();
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setDrawerOpen(false);
          return;
        }
        if (event.key !== "Tab") return;
        const drawer = document.getElementById("admin-drawer");
        if (!drawer) return;
        const focusable = [...drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
          (element) => element.offsetParent !== null,
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      };
      document.addEventListener("keydown", onKey);
      wasOpen.current = true;
      return () => document.removeEventListener("keydown", onKey);
    }
    if (wasOpen.current) {
      if (menuButtonRef.current?.offsetParent) menuButtonRef.current.focus();
      wasOpen.current = false;
    }
  }, [drawerOpen]);

  const toggleCollapsed = () => {
    const next = { ...preferences, sidebarCollapsed: !collapsed };
    setPreferences(next);
    // Persist only the sidebar flag so this does not commit an unrelated
    // appearance draft. The visual change is immediate even if the write fails.
    void saveSidebarCollapsed(!collapsed);
  };

  return (
    <div className="flex h-full overflow-hidden">
      <aside
        className="admin-sidebar hidden shrink-0 transition-[width] duration-300 lg:block"
        style={{ width: collapsed ? "var(--admin-sidebar-collapsed-w)" : "var(--admin-sidebar-w)" }}
      >
        <AdminSidebar
          pathname={pathname}
          activeHref={active?.href ?? null}
          collapsed={collapsed}
          badges={badgeSlots}
          brand={brand}
          identity={identity}
        />
      </aside>

      {drawerOpen && (
        <div id="admin-drawer" role="dialog" aria-modal="true" aria-label="Admin menu" className="fixed inset-0 z-40 lg:hidden">
          <div aria-hidden="true" onClick={() => setDrawerOpen(false)} className="absolute inset-0 bg-black/40" />
          <aside className="admin-sidebar absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-[var(--admin-sidebar-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <AdminSidebar
              pathname={pathname}
              activeHref={active?.href ?? null}
              collapsed={false}
              badges={badgeSlots}
              brand={brand}
              identity={identity}
              firstLinkRef={firstDrawerLinkRef}
              onNavigate={() => setDrawerOpen(false)}
              layoutId="admin-active-nav-drawer"
            />
          </aside>
        </div>
      )}

      <main inert={drawerOpen} className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-[68px] shrink-0 items-center justify-between gap-3 px-4 lg:px-6">
          <div className="flex min-w-0 shrink-0 items-center gap-2.5">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              aria-expanded={drawerOpen}
              aria-controls="admin-drawer"
              className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--admin-muted)] hover:bg-[var(--admin-surface)] hover:text-[var(--admin-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden h-9 w-9 items-center justify-center rounded-full text-[var(--admin-muted)] hover:bg-[var(--admin-surface)] hover:text-[var(--admin-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] lg:flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <div className="hidden h-7 w-px bg-[var(--admin-border)] md:block" aria-hidden="true" />
            <div className="hidden min-w-0 md:block">
              <p className="admin-eyebrow">Cyvrix workspace</p>
              <p className="truncate font-outfit text-base font-black text-[var(--admin-text)]">{active?.name ?? "Admin"}</p>
            </div>
          </div>

          <AdminCommandBar />

          <div className="flex shrink-0 items-center gap-1 rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface)] p-1 shadow-sm">
            <Link
              href="/admin/appearance"
              aria-label="Appearance settings"
              title="Appearance settings"
              className="hidden h-9 w-9 items-center justify-center rounded-full text-[var(--admin-muted)] transition-colors hover:bg-[var(--admin-surface-2)] hover:text-[var(--admin-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] sm:flex"
            >
              <Palette className="h-4 w-4" aria-hidden="true" />
            </Link>
            {notificationsSlot}
            <AdminAccountMenu identity={identity} />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 pb-10 pt-3 lg:px-6 xl:px-8">
          <div key={pathname} className="admin-page-enter mx-auto w-full max-w-[1600px]">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
