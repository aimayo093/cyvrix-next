import { Bell, Menu } from "lucide-react";

/**
 * What the admin area looks like while the sign-in check resolves.
 *
 * The previous fallback drew only a content skeleton, so a pending boundary
 * rendered a page with no sidebar, no header, no profile control and no
 * notification bell. That is indistinguishable from those things being broken,
 * and it is what an administrator sees whenever the database is slow.
 *
 * This keeps the frame in place and greys out only what is genuinely unknown.
 * `admin-shell` supplies the same palette tokens as the resolved shell, so the
 * loading frame does not flash from white to forest.
 */
export function AdminChromeFallback() {
  return (
    <div className="admin-shell flex h-screen overflow-hidden">
      <aside className="admin-sidebar hidden w-[var(--admin-sidebar-w)] shrink-0 flex-col lg:flex">
        <div className="flex h-20 shrink-0 items-center px-5">
          <div className="h-8 w-32 animate-pulse rounded-lg bg-white/10" />
        </div>
        <div className="mx-3 mb-4 h-16 animate-pulse rounded-2xl border border-white/10 bg-white/[0.045]" />
        <nav className="flex-1 space-y-5 px-3 py-4">
          {[2, 6, 6, 2, 3].map((count, group) => (
            <div key={group} className="space-y-1">
              <div className="mx-3 mb-2 h-2 w-16 animate-pulse rounded bg-white/10" />
              {Array.from({ length: count }).map((_, item) => (
                <div key={item} className="mx-1 h-9 animate-pulse rounded-full bg-white/[0.05]" />
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-[68px] shrink-0 items-center justify-between gap-3 px-4 lg:px-6">
          <div className="flex items-center gap-3">
            {/* The size of the real menu button, so the header does not shift. */}
            <span className="flex h-11 w-11 items-center justify-center lg:hidden" aria-hidden="true">
              <Menu className="h-5 w-5 text-[var(--admin-muted)]" />
            </span>
            <div className="hidden h-4 w-28 animate-pulse rounded bg-[var(--admin-surface-2)] md:block" />
          </div>
          <div className="mx-2 hidden h-10 max-w-2xl flex-1 animate-pulse rounded-full bg-[var(--admin-surface-2)] sm:block" />
          <div className="flex items-center gap-3">
            <Bell className="h-4 w-4 text-[var(--admin-muted)]" />
            <div className="h-8 w-8 animate-pulse rounded-full bg-[var(--admin-surface-2)]" />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 lg:px-8">
          <div className="space-y-4">
            <div className="h-9 w-56 animate-pulse rounded-lg bg-[var(--admin-surface-2)]" />
            <div className="grid grid-cols-1 gap-[var(--admin-gap)] md:grid-cols-2 xl:grid-cols-12">
              <div className="h-[460px] animate-pulse rounded-[var(--admin-radius)] border border-[var(--admin-border)] bg-[var(--admin-sidebar)] xl:col-span-8" />
              <div className="grid grid-cols-2 gap-[var(--admin-gap)] xl:col-span-4">
                {[0, 1, 2, 3].map((item) => (
                  <div
                    key={item}
                    className="h-[196px] animate-pulse rounded-[var(--admin-radius)] border border-[var(--admin-border)] bg-[var(--admin-surface)]"
                  />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-[var(--admin-gap)] xl:grid-cols-12">
              <div className="h-64 animate-pulse rounded-[var(--admin-radius)] border border-[var(--admin-border)] bg-[var(--admin-surface)] xl:col-span-8" />
              <div className="h-64 animate-pulse rounded-[var(--admin-radius)] border border-[var(--admin-border)] bg-[var(--admin-surface)] xl:col-span-4" />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
