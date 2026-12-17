"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/partner", label: "Overview", exact: true },
  { href: "/partner/work-orders", label: "Work orders" },
  { href: "/partner/work-orders/new", label: "New request" },
  { href: "/partner/invoices", label: "Invoices" },
  { href: "/partner/sites", label: "Sites" },
  { href: "/partner/team", label: "Team" },
  { href: "/partner/messages", label: "Messages" },
  { href: "/partner/profile", label: "Profile" },
];

export function PartnerNav({ showInvoices = true }: { showInvoices?: boolean }) {
  const pathname = usePathname();
  const visible = showInvoices ? items : items.filter((item) => item.href !== "/partner/invoices");
  return (
    <nav aria-label="Partner portal" className="flex flex-wrap gap-2">
      {visible.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : item.href === "/partner/work-orders"
            ? pathname === "/partner/work-orders" || /^\/partner\/work-orders\/[0-9a-f-]{36}$/i.test(pathname)
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-bold transition-colors ${active ? "bg-[#041635] text-white" : "border border-slate-200 bg-white text-[#041635] hover:border-[#1678CC]"}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
