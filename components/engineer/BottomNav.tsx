"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Home, UserRound } from "lucide-react";

/** Only pages that exist. Jobs, Schedule and Earnings join when they are built. */
const ITEMS = [
  { href: "/engineer-app", label: "Home", icon: Home },
  { href: "/engineer-app/application", label: "Application", icon: ClipboardList },
  { href: "/engineer-app/profile", label: "Profile", icon: UserRound },
];

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#071126] pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-2xl">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const current = href === "/engineer-app" ? pathname === href : pathname.startsWith(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2691F0] ${current ? "text-[#7ab8f4]" : "text-slate-400 hover:text-white"}`}
              >
                <Icon className="h-6 w-6" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
