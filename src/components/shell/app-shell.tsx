"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { isActive, SETTINGS, TABS, type NavItem } from "./nav";

function Wordmark() {
  return (
    <Link href="/" className="font-display text-2xl font-extrabold tracking-tight">
      trkr
    </Link>
  );
}

function RailLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-pill border-2 px-4 font-display text-base font-bold transition-colors duration-150",
        active
          ? "border-line bg-strength text-on-accent shadow-nb-sm"
          : "border-transparent hover:bg-sunken",
      )}
    >
      <Icon className="size-5" aria-hidden />
      {item.label}
    </Link>
  );
}

function TabLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className="group flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 pt-1.5"
    >
      <span
        className={cn(
          "grid h-8 w-14 place-items-center rounded-pill border-2 transition-colors duration-150",
          active ? "border-line bg-strength text-on-accent" : "border-transparent",
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <span className={cn("text-label leading-4", active ? "font-extrabold" : "font-semibold text-ink-muted")}>
        {item.label}
      </span>
    </Link>
  );
}

// Pathname-dependent pieces live in their own components behind Suspense, so the
// shell itself stays static under cacheComponents (usePathname is dynamic).
function RailNav() {
  const pathname = usePathname();
  return (
    <>
      <nav aria-label="Main" className="flex flex-col gap-2">
        {TABS.map((t) => (
          <RailLink key={t.href} item={t} pathname={pathname} />
        ))}
      </nav>
      <div className="mt-auto">
        <RailLink item={SETTINGS} pathname={pathname} />
      </div>
    </>
  );
}

function SettingsButton({ pathname }: { pathname: string }) {
  const settingsActive = isActive(pathname, SETTINGS.href);
  return (
    <Link
      href={SETTINGS.href}
      aria-label="Settings"
      aria-current={settingsActive ? "page" : undefined}
      className={cn(
        "grid size-12 place-items-center rounded-pill border-2",
        settingsActive ? "border-line bg-strength text-on-accent" : "border-transparent",
      )}
    >
      <SETTINGS.icon className="size-6" aria-hidden />
    </Link>
  );
}

function ActiveSettingsButton() {
  return <SettingsButton pathname={usePathname()} />;
}

function TabBar({ pathname }: { pathname: string }) {
  return (
    <>
      {TABS.map((t) => (
        <TabLink key={t.href} item={t} pathname={pathname} />
      ))}
    </>
  );
}

function ActiveTabBar() {
  return <TabBar pathname={usePathname()} />;
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r-2 border-line bg-surface px-4 py-6 md:flex">
        <div className="px-4">
          <Wordmark />
        </div>
        <Suspense fallback={null}>
          <RailNav />
        </Suspense>
      </aside>

      <div className="min-w-0">
        {/* Mobile top bar */}
        <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
          <Wordmark />
          <Suspense fallback={<SettingsButton pathname="" />}>
            <ActiveSettingsButton />
          </Suspense>
        </div>

        <main className="mx-auto w-full max-w-4xl px-4 pb-32 md:px-10 md:pb-16">{children}</main>
      </div>

      {/* Mobile tab bar */}
      <nav
        aria-label="Main"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex border-t-2 border-line bg-surface md:hidden"
      >
        <Suspense fallback={<TabBar pathname="" />}>
          <ActiveTabBar />
        </Suspense>
      </nav>
    </div>
  );
}
