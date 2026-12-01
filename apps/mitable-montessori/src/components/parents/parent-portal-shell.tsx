"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BookOpen, CalendarDays, ChartNoAxesCombined, FileText, Home } from "lucide-react";
import { UserMenu } from "@/components/app/UserMenu";
import type { ParentChild } from "@/lib/parents/portal";
import { getSchoolBranding } from "@/lib/branding/school";

const NAV_ITEMS = [
  { href: "/parents/overview", label: "Overview", icon: Home },
  { href: "/parents/attendance", label: "Attendance", icon: CalendarDays },
  { href: "/parents/progress", label: "Progress", icon: ChartNoAxesCombined },
  { href: "/parents/reports", label: "Reports", icon: FileText },
];

export function ParentPortalShell({
  children,
  firstName,
  email,
  linkedChildren,
  schoolName,
}: {
  children: React.ReactNode;
  firstName: string;
  email: string;
  linkedChildren: ParentChild[];
  schoolName?: string | null;
}) {
  const brand = getSchoolBranding(schoolName);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const selectedId = searchParams.get("child") || linkedChildren[0]?.id || "";

  const hrefFor = (path: string, childId = selectedId) =>
    childId ? `${path}?child=${encodeURIComponent(childId)}` : path;

  const switchChild = (childId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("child", childId);
    // An individual report belongs to one child. When the parent changes
    // children from that view, return to the new child's report list rather
    // than carrying the old child's report id into the new selection.
    const section = pathname.startsWith("/parents/reports/")
      ? "/parents/reports"
      : NAV_ITEMS.some((item) => pathname.startsWith(item.href))
        ? pathname
        : "/parents/overview";
    router.push(`${section}?${params.toString()}`);
  };

  const selector =
    linkedChildren.length > 0 ? (
      <label className="flex min-w-0 items-center gap-3 rounded-xl border border-border/80 bg-surface px-3 py-2 shadow-sm sm:px-4">
        <span className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-terracotta-deep sm:grid">
          <BookOpen className="h-[18px] w-[18px]" strokeWidth={1.7} aria-hidden />
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
            Viewing data for
          </span>
          <select
            aria-label="Child whose data you are viewing"
            value={selectedId}
            onChange={(event) => switchChild(event.target.value)}
            className="min-w-0 w-full max-w-52 appearance-none border-0 bg-transparent p-0 pr-5 text-sm font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
          >
            {linkedChildren.map((child) => (
              <option key={child.id} value={child.id}>
                {child.name}
              </option>
            ))}
          </select>
        </span>
      </label>
    ) : null;

  return (
    <div className="flex min-h-screen bg-canvas print:block print:min-h-0 print:bg-white">
      <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r border-border bg-muted px-[14px] py-5 lg:flex print:!hidden">
        <Link
          href={hrefFor("/parents/overview")}
          className="mb-4 border-b border-border px-2 pb-[18px] no-underline"
        >
          {brand ? (
            <img src={brand.logoPath} alt={brand.name} className="h-[54px] w-auto object-contain" />
          ) : (
            <div className="font-display text-[28px] leading-none text-ink">Mitable</div>
          )}
          <div className="label-cap mt-0.5 text-ink-muted">Parents</div>
        </Link>
        <nav>
          {NAV_ITEMS.map((item) => {
            const active = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={hrefFor(item.href)}
                className={`mb-0.5 flex items-center gap-2.5 rounded-[9px] border px-2.5 py-2.5 text-[13px] font-medium no-underline ${
                  active
                    ? "border-border bg-surface text-ink"
                    : "border-transparent text-ink-secondary hover:bg-surface/70"
                }`}
              >
                <Icon className="h-[17px] w-[17px]" strokeWidth={1.6} aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex-1" />
        <UserMenu
          email={email}
          firstName={firstName}
          roleLabel="Parent"
          variant="row"
          direction="up"
          align="left"
          signOutHref="/parents/login"
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="sticky top-0 z-20 flex min-h-[84px] items-center justify-between gap-3 border-b border-border/70 bg-canvas/90 px-4 py-3 backdrop-blur lg:justify-end lg:px-8 print:!hidden">
          <Link
            href={hrefFor("/parents/overview")}
            className="shrink-0 font-display text-xl text-ink no-underline lg:hidden"
          >
            {brand ? (
              <img src={brand.logoPath} alt={brand.name} className="h-11 w-auto object-contain" />
            ) : (
              "Mitable"
            )}
          </Link>
          <div className="flex min-w-0 items-center justify-end gap-2 sm:gap-3">
            {selector}
            <div className="shrink-0 lg:hidden">
              <UserMenu email={email} firstName={firstName} signOutHref="/parents/login" />
            </div>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 pb-24 sm:px-7 lg:px-8 lg:py-8 lg:pb-8 print:p-0">
          {children}
        </main>
        {brand ? (
          <footer className="border-t border-border px-4 py-4 text-center text-xs text-ink-muted lg:px-8 print:!hidden">
            Questions? Contact the Head of Learning at{" "}
            <a href={`mailto:${brand.contactEmail}`} className="underline">
              {brand.contactEmail}
            </a>
          </footer>
        ) : null}
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border bg-surface px-1 py-2 lg:hidden print:!hidden">
        {NAV_ITEMS.map((item) => {
          const active = pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={hrefFor(item.href)}
              className={`flex flex-col items-center gap-1 rounded-md py-1 text-[10px] font-medium no-underline ${
                active ? "text-terracotta-deep" : "text-ink-muted"
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.7} aria-hidden />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
