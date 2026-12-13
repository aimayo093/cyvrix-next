"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUpRight, CornerDownLeft, Search } from "lucide-react";
import { ADMIN_NAV } from "@/lib/admin-nav";

type Destination = {
  name: string;
  href: string;
  group: string;
};

const DESTINATIONS: Destination[] = ADMIN_NAV.flatMap((group) =>
  [...group.primary, ...(group.more ?? [])].map((item) => ({
    name: item.name,
    href: item.href,
    group: group.group,
  })),
);

/**
 * The workspace command bar. It searches the real admin navigation and opens
 * the selected page with the keyboard. Record search belongs to each module;
 * this never pretends to query data that has no server-side search endpoint.
 */
export function AdminCommandBar() {
  const router = useRouter();
  const pathname = usePathname();
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);

  React.useEffect(() => {
    const close = window.setTimeout(() => {
      setOpen(false);
      setQuery("");
    }, 0);
    return () => window.clearTimeout(close);
  }, [pathname]);

  React.useEffect(() => {
    if (!open) return;
    document.getElementById(`admin-command-option-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  React.useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const needle = query.trim().toLowerCase();
  const results = needle
    ? DESTINATIONS.filter(
        (item) =>
          item.name.toLowerCase().includes(needle) ||
          item.href.toLowerCase().includes(needle) ||
          item.group.toLowerCase().includes(needle),
      )
    : DESTINATIONS;

  const choose = (destination: Destination) => {
    setOpen(false);
    setQuery("");
    router.push(destination.href);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((current) => Math.min(current + 1, Math.max(0, results.length - 1)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActive((current) => Math.max(current - 1, 0));
    } else if (event.key === "Enter" && open && results[active]) {
      event.preventDefault();
      choose(results[active]);
    }
  };

  const listId = "admin-command-results";
  const activeId = open && results[active] ? `admin-command-option-${active}` : undefined;

  return (
    <div
      ref={wrapperRef}
      className="relative min-w-0 flex-1 lg:max-w-2xl"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
      onKeyDown={(event) => {
        // Escape works from the input and from a focused result button.
        if (event.key === "Escape") {
          event.preventDefault();
          setOpen(false);
          inputRef.current?.focus();
        }
      }}
    >
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-muted)]"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => {
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={open}
        aria-controls={open && results.length > 0 ? listId : undefined}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-activedescendant={activeId}
        aria-label="Search admin pages"
        placeholder="Search workspace..."
        className="h-10 w-full rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface)] pl-10 pr-3 text-sm font-semibold text-[var(--admin-text)] shadow-sm outline-none transition-colors placeholder:text-[var(--admin-muted)] focus:border-[var(--admin-accent)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--admin-accent)_18%,transparent)] sm:pr-20"
      />
      <span
        className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-[var(--admin-muted)] sm:inline-flex"
        aria-hidden="true"
      >
        Ctrl / ⌘ K
      </span>

      {open && (
        <div
          className="fixed left-3 right-3 top-[74px] z-50 overflow-hidden rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-2xl sm:absolute sm:left-0 sm:right-0 sm:top-full sm:mt-2"
        >
          <div className="flex items-center justify-between border-b border-[var(--admin-border)] px-4 py-2.5">
            <p className="admin-eyebrow">{needle ? "Matching pages" : "All workspace pages"}</p>
            <p className="text-[10px] font-semibold text-[var(--admin-muted)]">
              {results.length} page{results.length === 1 ? "" : "s"}
            </p>
          </div>
          {results.length === 0 ? (
            <div className="px-4 py-6">
              <p className="text-sm font-bold text-[var(--admin-text)]">No admin page matches “{query.trim()}”.</p>
              <p className="mt-1 text-xs font-medium leading-relaxed text-[var(--admin-muted)]">
                Search pages by name, group or path. Records are searched inside their own module.
              </p>
            </div>
          ) : (
            <ul id={listId} role="listbox" aria-label="Admin pages" className="max-h-[min(60vh,26rem)] overflow-y-auto p-1.5">
              {results.map((destination, index) => {
                const selected = index === active;
                return (
                  <li key={destination.href} role="presentation">
                    <button
                      id={`admin-command-option-${index}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={selected}
                      onMouseEnter={() => setActive(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(destination)}
                      className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)] ${
                        selected ? "bg-[var(--admin-surface-2)] text-[var(--admin-text)]" : "text-[var(--admin-text)] hover:bg-[var(--admin-surface-2)]"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{destination.name}</span>
                        <span className="block truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--admin-muted)]">
                          {destination.group} · {destination.href}
                        </span>
                      </span>
                      {selected ? (
                        <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[var(--admin-accent)]" aria-hidden="true" />
                      ) : (
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--admin-muted)]" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--admin-border)] px-4 py-2.5 text-[10px] font-semibold text-[var(--admin-muted)]">
            <span>↑↓ navigate</span>
            <span>Enter open</span>
            <span>Esc close</span>
            <span className="ml-auto">Pages only</span>
          </div>
        </div>
      )}
    </div>
  );
}
