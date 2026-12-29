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

  const paged = surface === "mobile" && tabs.length > 4;
  const tabKey = tabs.map(tab => tab.href).join("|");
  useEffect(() => {
    const strip = stripRef.current;
    const tab = activeRef.current;
    if (!strip || !tab) return;
    const links = Array.from(strip.querySelectorAll("a"));
    function layout(bar: HTMLDivElement, active: HTMLAnchorElement) {
      if (!bar.clientWidth) return;
      if (paged) {
        // Fit whole labels between snap points, keeping every tab swipeable.
        const width = bar.getBoundingClientRect().width;
        const gap = parseFloat(getComputedStyle(bar).columnGap);
        const sizes = links.map(link => link.getBoundingClientRect().width);
        let start = 0;
        let used = 0;
        let page = 0;
        let selected = 0;
        for (let i = 0; i < links.length; i++) {
          used += sizes[i] + (i > start ? gap : 0);
          if (links[i] === active) selected = page;
          if (i + 1 < links.length && used + gap + sizes[i + 1] <= width) continue;
          const spare = Math.max(0, width - used);
          const extra = i === start ? 0 : Math.min(gap, spare / (i - start));
          for (let j = start; j <= i; j++) {
            links[j].style.scrollSnapAlign = j === start ? "start" : "none";
            links[j].style.marginRight = (j === i ? spare - extra * (i - start) : extra) + "px";
          }
          page += width + gap;
          start = i + 1;
          used = 0;
        }
        bar.scrollLeft = selected;
      } else {
        const left = active.getBoundingClientRect().left - bar.getBoundingClientRect().left;
        if (left < 32 || left + active.offsetWidth > bar.clientWidth - 32) {
          bar.scrollLeft += left + (active.offsetWidth - bar.clientWidth) / 2;
        }
      }
    }
    const observer = new ResizeObserver(() => layout(strip, tab));
    observer.observe(strip);
    links.forEach(link => observer.observe(link));
    return () => {
      observer.disconnect();
      links.forEach(link => {
        link.style.removeProperty("margin-right");
        link.style.removeProperty("scroll-snap-align");
      });
    };
  }, [pathname, paged, tabKey]);

  return (
    <div className={cn("min-w-0 items-center gap-2 mb-2 md:mb-3", className)}>
      <div
        ref={stripRef}
        data-testid="hub-tabs"
        data-surface={surface}
        data-fade={paged ? undefined : fadeAttribute(edges)}
        style={paged ? { scrollSnapType: "x mandatory" } : undefined}
        className={cn("fa-hubstrip min-w-0 flex-1 gap-4 overflow-x-auto border-b", surface === "desktop" && "flex-wrap gap-y-0", className)}
      >
        {tabs.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              ref={active ? activeRef : undefined}
              href={tab.href}
              onNavigate={() => window.scrollTo({ top: 0, behavior: "instant" })}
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
      {paged && (
        <label className="relative flex h-11 shrink-0 items-center gap-0.5 px-1 text-sm font-medium text-primary focus-within:ring-2">
          {t("nav.every")} <ChevronDown aria-hidden className="size-4" />
          <select
            aria-label={t("ux.all")}
            className="absolute inset-0 h-full w-full opacity-0"
            value={pathname}
            onChange={(event) => {
              // Selecting a sibling after closing a dialog can retain the
              // old account row's vertical offset and hide the active tab.
              window.scrollTo({ top: 0, behavior: "instant" });
              router.push(event.target.value, { scroll: false });
            }}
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
