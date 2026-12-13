"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  BadgeCheck,
  Briefcase,
  Building2,
  ChevronDown,
  CircleUserRound,
  ExternalLink,
  FileText,
  Footprints,
  Globe,
  Handshake,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu as MenuIcon,
  MessageSquare,
  Newspaper,
  Palette,
  PhoneCall,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Tags,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { AdminBrand } from "@/lib/admin-brand";
import type { AdminIdentity } from "@/components/admin/AdminHeaderMenus";
import { ADMIN_NAV, isInMore, type AdminNavIcon, type AdminNavItem } from "@/lib/admin-nav";
import { useAdminAppearance } from "@/components/admin/appearance/AdminAppearanceProvider";
import { motionSeconds } from "@/lib/admin-appearance";

const ICONS: Record<AdminNavIcon, LucideIcon> = {
  today: LayoutDashboard,
  drafts: Sparkles,
  inbox: Inbox,
  ticket: MessageSquare,
  building: Building2,
  survey: Star,
  mail: Mail,
  pages: FileText,
  home: Home,
  blog: Newspaper,
  services: Wrench,
  navigation: MenuIcon,
  footer: Footprints,
  brand: Palette,
  image: ImageIcon,
  social: Globe,
  partner: Handshake,
  trusted: Users,
  compliance: BadgeCheck,
  product: Tags,
  industry: Briefcase,
  faq: HelpCircle,
  legal: Scale,
  careers: Briefcase,
  contact: PhoneCall,
  testimonial: Star,
  shield: ShieldCheck,
  audit: ScrollText,
  status: Activity,
  profile: CircleUserRound,
  settings: Settings,
  appearance: Palette,
};

const MORE_KEY = "admin_nav_more_open";

function readMoreOpen(): boolean | null {
  try {
    const saved = localStorage.getItem(MORE_KEY);
    return saved === "true" ? true : saved === "false" ? false : null;
  } catch {
    return null;
  }
}

function initialsFor(identity: AdminIdentity): string {
  const source = identity.name?.trim() || identity.email;
  const words = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = words.slice(0, 2).map((word) => word[0]).join("");
  return (letters || source.slice(0, 2)).toUpperCase();
}

function readableRole(role: string): string {
  const spaced = role.replace(/_/g, " ").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export type BadgeSlots = { enquiries: React.ReactNode; tickets: React.ReactNode; drafts: React.ReactNode };

/**
 * The admin navigation. Used twice by AdminLayoutClient: docked at `lg` and up
 * (collapsible to icons), and inside the off-canvas drawer below that.
 *
 * The selected item is an off-white tab that reaches the sidebar edge, with
 * concave notches above and below. Framer Motion's shared layout id slides the
 * tab between items instead of redrawing it.
 */
export function AdminSidebar({
  pathname,
  activeHref,
  collapsed,
  badges,
  firstLinkRef,
  onNavigate,
  brand,
  identity,
  layoutId = "admin-active-nav",
}: {
  pathname: string;
  activeHref: string | null;
  collapsed: boolean;
  badges: BadgeSlots;
  firstLinkRef?: React.Ref<HTMLAnchorElement>;
  onNavigate?: () => void;
  brand: AdminBrand;
  identity: AdminIdentity;
  /** Unique per mounted sidebar so docked and drawer pills never merge. */
  layoutId?: string;
}) {
  const [moreOpen, setMoreOpen] = React.useState<boolean | null>(null);
  const { preferences } = useAdminAppearance();
  const reduced = useReducedMotion();

  React.useEffect(() => {
    const restore = window.setTimeout(() => setMoreOpen((current) => current ?? readMoreOpen()), 0);
    return () => window.clearTimeout(restore);
  }, []);
  const showMore = moreOpen ?? (activeHref !== null && isInMore(activeHref));

  const toggleMore = () => {
    const next = !showMore;
    setMoreOpen(next);
    try {
      localStorage.setItem(MORE_KEY, String(next));
    } catch {
      // A private window can refuse storage; the toggle still works.
    }
  };

  const duration =
    reduced || preferences.reducedMotion ? 0 : motionSeconds(preferences.motion);

  const renderItem = (item: AdminNavItem, index: number) => {
    const Icon = ICONS[item.icon];
    const active = item.href === activeHref || (activeHref === null && item.href === pathname);
    return (
      <Link
        key={item.href}
        ref={index === 0 ? firstLinkRef : undefined}
        href={item.href}
        title={collapsed ? item.name : undefined}
        aria-current={active ? "page" : undefined}
        data-active={active ? "true" : undefined}
        data-collapsed={collapsed ? "true" : undefined}
        onClick={onNavigate}
        className={`admin-nav-link ${collapsed ? "justify-center !px-0" : ""}`}
      >
        {active && (
          <motion.span
            layoutId={layoutId}
            className="admin-nav-pill"
            transition={{ duration, ease: [0.16, 1, 0.3, 1] }}
          />
        )}
        <span className="admin-nav-icon relative z-10">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        {collapsed ? (
          <span className="sr-only">{item.name}</span>
        ) : (
          <span className="relative z-10 truncate">{item.name}</span>
        )}
        {!collapsed && item.badge && (
          <span className={`relative z-10 ml-auto ${active ? "mr-3" : ""}`}>{badges[item.badge]}</span>
        )}
      </Link>
    );
  };

  let linkIndex = 0;
  return (
    <div className="flex h-full flex-col">
      <div className={`flex shrink-0 items-center ${collapsed ? "h-20 justify-center px-2" : "h-20 px-5"}`}>
        <Link
          href="/admin"
          onClick={onNavigate}
          aria-label={`${brand.alt} admin, Dashboard`}
          className="flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
        >
          {collapsed ? (
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--admin-surface)] shadow-sm">
              <Image src={brand.icon} alt="" width={28} height={28} unoptimized className="h-7 w-7 object-contain" />
            </span>
          ) : (
            <Image
              src={brand.logoOnDark}
              alt=""
              width={176}
              height={40}
              unoptimized
              className="h-9 w-auto max-w-[11rem] object-contain object-left"
            />
          )}
        </Link>
      </div>

      <div className={`${collapsed ? "mx-2 mb-3" : "mx-3 mb-4"}`}>
        <div
          className={`rounded-2xl border border-white/10 bg-white/[0.045] ${
            collapsed ? "flex justify-center px-1.5 py-2" : "px-3 py-3"
          }`}
        >
          <div className={`flex items-center ${collapsed ? "justify-center" : "gap-3"}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--admin-accent)] text-[11px] font-black tracking-wide text-[var(--admin-accent-contrast)] shadow-sm">
              {initialsFor(identity)}
            </span>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-[var(--admin-sidebar-text)]">
                  {identity.name?.trim() || identity.email.split("@")[0]}
                </p>
                <p className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-sidebar-muted)]">
                  {readableRole(identity.role)}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <nav
          aria-label="Admin"
          className="admin-sidebar-nav h-full space-y-4 overflow-y-auto overflow-x-hidden px-3 pb-6 pt-1"
        >
          {ADMIN_NAV.map((group) => (
            <div key={group.group} className="space-y-0.5">
              {collapsed ? (
                <div className="mx-2 my-2 h-px bg-white/10" aria-hidden="true" />
              ) : (
                <p className="px-3 pb-1 text-[9px] font-black uppercase tracking-[0.2em] text-[var(--admin-sidebar-muted)]">
                  {group.group}
                </p>
              )}
              {group.primary.map((item) => renderItem(item, linkIndex++))}
              {group.more && (
                <>
                  {showMore && group.more.map((item) => renderItem(item, linkIndex++))}
                  {!collapsed && (
                    <button
                      type="button"
                      onClick={toggleMore}
                      aria-expanded={showMore}
                      className="admin-nav-link w-full"
                    >
                      <span className="admin-nav-icon">
                        <ChevronDown
                          className={`h-4 w-4 transition-transform ${showMore ? "rotate-180" : ""}`}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="truncate">{showMore ? "Fewer pages" : `${group.more.length} more pages`}</span>
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </nav>
        <div className="admin-nav-fade" aria-hidden="true" />
      </div>

      <div className="mt-auto space-y-0.5 border-t border-white/10 p-3">
        <Link
          href="/"
          target="_blank"
          rel="noopener"
          onClick={onNavigate}
          title={collapsed ? "View website (opens in a new tab)" : undefined}
          className={`admin-nav-link w-full ${collapsed ? "justify-center !px-0" : ""}`}
        >
          <span className="admin-nav-icon">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </span>
          {collapsed ? (
            <span className="sr-only">View website (opens in a new tab)</span>
          ) : (
            <span>
              View website<span className="sr-only"> (opens in a new tab)</span>
            </span>
          )}
        </Link>
        <form action="/api/auth/logout" method="POST">
          <button
            type="submit"
            title={collapsed ? "Sign out" : undefined}
            className={`admin-nav-link w-full text-left hover:!bg-rose-500/10 hover:!text-rose-100 ${
              collapsed ? "justify-center !px-0" : ""
            }`}
          >
            <span className="admin-nav-icon">
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </span>
            {collapsed ? <span className="sr-only">Sign out</span> : <span>Sign out</span>}
          </button>
        </form>
      </div>
    </div>
  );
}
