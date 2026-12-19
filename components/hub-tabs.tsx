"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { useHiddenSections } from "@/hooks/use-hidden-sections";
import { fadeAttribute, useScrollEdges } from "@/hooks/use-scroll-edges";
import { useI18n } from "@/lib/i18n/context";
import { findHub, type NavSurface, type NavTab } from "@/lib/navigation";
import { cn } from "@/lib/utils";

// Sub-navigation for grouped sections ("hubs"): when the current route belongs to
// a hub, this renders a tab bar to its sibling screens. Keeps the sidebar short
// while leaving every page one click away. Renders nothing outside a hub.
//
// The two surfaces group screens differently, so both strips are rendered and
// the breakpoint picks one. It has to be CSS rather than a width check: the app
// ships as a static export, and measuring the window first would flash the
// wrong strip on every load.
export function HubTabs() {
  return (
    <>
      <Strip surface="desktop" className="hidden md:flex" />
      <Strip surface="mobile" className="flex md:hidden" />
    </>
  );
}

function Strip({ surface, className }: { surface: NavSurface; className: string }) {
  const pathname = usePathname();
  const { hidden } = useHiddenSections();
  const hub = findHub(pathname, surface);
  if (!hub) return null;
  // Скрытая вкладка исчезает, а та, на которой сейчас человек, остаётся: иначе
  // экран, открытый по ссылке, выглядел бы потерянным.
  const tabs = hub.tabs.filter((tab) => tab.href === pathname || !hidden.has(tab.href));

  return <StripBar surface={surface} className={className} tabs={tabs} pathname={pathname} />;
}

function StripBar({
  surface,
  className,
  tabs,
  pathname
}: {
  surface: NavSurface;
  className: string;
  tabs: NavTab[];
  pathname: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const stripRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  // Полосы без полосы прокрутки не видно, что она прокручивается: на телефоне
  // последняя вкладка просто обрывалась («Subsc»). Край, за которым есть ещё,
  // гаснет (data-fade → маска в globals.css) — так видно, что дальше продолжение.
  const edges = useScrollEdges(stripRef);

  // Открытая вкладка — в поле зрения. Пришедший по ссылке на «Подписки» иначе
  // видел полосу с начала, а свою вкладку — за краем экрана.
  useEffect(() => {
    const strip = stripRef.current;
    const tab = activeRef.current;
    if (!strip || !tab) return;
    function reveal(bar: HTMLDivElement, active: HTMLAnchorElement) {
      if (!bar.clientWidth) return;
      const left = active.getBoundingClientRect().left - bar.getBoundingClientRect().left;
      if (left < 32 || left + active.offsetWidth > bar.clientWidth - 32) {
        bar.scrollLeft += left + (active.offsetWidth - bar.clientWidth) / 2;
      }
    }
    // Both strips stay mounted when rotating a tablet or folding the sidebar.
    // Recheck the active tab when a hidden strip becomes visible.
    reveal(strip, tab);
    const observer = new ResizeObserver(() => reveal(strip, tab));
    observer.observe(strip);
    return () => observer.disconnect();
  }, [pathname]);

  return (
    <div className={cn("min-w-0 items-center gap-2 mb-2 md:mb-3", className)}>
      <div
        ref={stripRef}
        data-testid="hub-tabs"
        data-surface={surface}
        data-fade={fadeAttribute(edges)}
        className={cn("fa-hubstrip min-w-0 flex-1 gap-4 overflow-x-auto border-b", className)}
      >
        {tabs.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              ref={active ? activeRef : undefined}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center shrink-0 snap-center whitespace-nowrap border-b-2 px-0.5 text-sm font-medium transition-colors",
                active
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {t(tab.labelKey)}
            </Link>
          );
        })}
      </div>
      {surface === "mobile" && tabs.length > 4 && (
        <label className="relative flex h-11 shrink-0 items-center gap-0.5 px-1 text-sm font-medium text-primary focus-within:ring-2">
          {t("nav.every")} <ChevronDown aria-hidden className="size-4" />
          <select
            aria-label={t("ux.all")}
            className="absolute inset-0 h-full w-full opacity-0"
            value={pathname}
            onChange={(event) => router.push(event.target.value)}
          >
            {tabs.map((tab) => (
              <option key={tab.href} value={tab.href}>
                {t(tab.labelKey)}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
