"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Building2, CalendarDays, ChevronDown, CreditCard, House, LayoutGrid, LogOut, MessageSquarePlus, Plane, Search } from "lucide-react";
import { cn } from "@/lib/utils";

const TILES = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/interviews", label: "Interviews", icon: CalendarDays },
  { href: "/trips", label: "Trips", icon: Plane },
  { href: "/cards", label: "Cards", icon: CreditCard },
  { href: "/programs", label: "Programs", icon: Building2 },
  { href: "/settings", label: "Home base", icon: House },
] as const;

export type NextUp = { href: string; label: string; warn?: boolean };

/** Tile navigation sidebar (slate CRM style). On phones it becomes a scrolling row of tiles. */
export function Sidebar({ email, homeLabel, nextUp, signOut }: { email: string; homeLabel: string; nextUp: NextUp[]; signOut: () => Promise<void> }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [q, setQ] = useState("");
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <aside className="flex flex-col gap-4 border-b bg-sidebar px-3.5 py-4 md:sticky md:top-0 md:h-svh md:w-72 md:shrink-0 md:border-r md:border-b-0 md:py-5">
      <Link href="/" className="flex items-center gap-2.5 px-1.5 text-lg font-medium">
        <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Plane className="size-3.5" aria-hidden />
        </span>
        Interview Planner
      </Link>

      <form
        role="search"
        className="hidden items-center gap-2 border-b px-1.5 pb-2 md:flex"
        onSubmit={(e) => {
          e.preventDefault();
          router.push(`/programs?q=${encodeURIComponent(q)}`);
        }}
      >
        <Search className="size-4 text-muted-foreground" aria-hidden />
        <label htmlFor="sidebar-search" className="sr-only">
          Search programs
        </label>
        <input
          id="sidebar-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search programs, cities…"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </form>

      <nav aria-label="Main" className="flex gap-2 overflow-x-auto md:grid md:grid-cols-2 md:overflow-visible">
        {TILES.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={active(href) ? "page" : undefined}
            className={cn(
              "flex min-w-24 shrink-0 flex-col items-center justify-center gap-1.5 rounded-2xl border py-3 text-sm transition-colors md:h-22 md:min-w-0",
              active(href) ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
            )}
          >
            <Icon className="size-4.5" aria-hidden />
            {label}
          </Link>
        ))}
      </nav>

      {nextUp.length > 0 && (
        <div className="hidden md:block">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 px-1.5 py-1 text-sm font-medium">
            <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} aria-hidden />
            Next up
          </button>
          {open && (
            <ul className="mt-1 space-y-0.5">
              {nextUp.map((n) => (
                <li key={n.href + n.label}>
                  <Link href={n.href} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-sidebar-accent">
                    <span className={cn("size-2 rounded-[3px]", n.warn ? "bg-chart-4" : "bg-chart-1")} aria-hidden />
                    <span className="truncate">{n.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Link
        href="/feedback"
        className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-sidebar-accent md:mt-auto", active("/feedback") && "bg-sidebar-accent font-medium")}
        aria-current={active("/feedback") ? "page" : undefined}
      >
        <MessageSquarePlus className="size-4 text-muted-foreground" aria-hidden /> Send feedback
      </Link>

      <div className="hidden items-center gap-2 md:flex">
        <div className="flex h-13 min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-primary px-3 text-primary-foreground">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-chart-1 text-xs font-semibold text-white">
            {email.slice(0, 2).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{email}</span>
            <span className="block truncate text-xs opacity-75">{homeLabel}</span>
          </span>
        </div>
        <form action={signOut}>
          <button type="submit" aria-label="Sign out" title="Sign out" className="flex size-13 items-center justify-center rounded-2xl border bg-card hover:bg-muted">
            <LogOut className="size-4.5" aria-hidden />
          </button>
        </form>
      </div>
    </aside>
  );
}
