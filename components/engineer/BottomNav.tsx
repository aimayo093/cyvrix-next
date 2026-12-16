"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BriefcaseBusiness, Home, MessageCircle, UserRound, WalletCards } from "lucide-react";

/** The founder's design has Chat third. Messaging is not built, so that place is Support until it is. */
const ITEMS = [
  { href: "/engineer-app", label: "Home", icon: Home },
  { href: "/engineer-app/jobs", label: "Jobs", icon: BriefcaseBusiness },
  { href: "/engineer-app/support", label: "Support", icon: MessageCircle },
  { href: "/engineer-app/earnings", label: "Earnings", icon: WalletCards },
  { href: "/engineer-app/profile", label: "Profile", icon: UserRound },
];

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/15 bg-[#0a1322] pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-2xl">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const current = href === "/engineer-app" ? pathname === href : pathname.startsWith(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2691F0] ${current ? "text-[#7ab8f4]" : "text-slate-300 hover:text-white"}`}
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
