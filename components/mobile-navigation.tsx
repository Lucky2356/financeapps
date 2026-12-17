"use client";

import { SyncStatusIndicator } from "@/components/sync/sync-status";
import { Plus, Search, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useI18n } from "@/lib/i18n/context";
import { useHiddenSections } from "@/hooks/use-hidden-sections";
import { useSafeTop } from "@/hooks/use-safe-top";
import { activeNavHref, findHub, MAIN_NAV, MOBILE_PRIMARY } from "@/lib/navigation";
import { FAB_RING } from "@/components/ui/fab";
import { cn } from "@/lib/utils";
import { AmountsToggle } from "@/components/amounts-toggle";

/**
 * Что ставить на место скрытого пункта. Без замены слева от круглой кнопки
 * оставалось бы два пункта, справа — один, и панель выглядела бы перекошенной.
 */
const FALLBACK_ITEM = MAIN_NAV.find((item) => item.href === "/settings")!;

/** The label of the screen the user is on — the header's only title. */
function useScreenTitle(pathname: string): string {
  const { t } = useI18n();
  const tab = findHub(pathname)?.tabs.find((item) => item.href === pathname);
  if (tab) return t(tab.labelKey);
  const main = MAIN_NAV.find((item) => item.href === pathname);
  if (main) return t(main.labelKey);
  return t("shell.subtitle");
}

// One header for every screen: the name of the screen you are on, and the two
// controls that are useful everywhere. Search opens the command palette the app
// already has.
export function MobileTopBar() {
  const pathname = usePathname();
  const { t } = useI18n();
  const screenTitle = useScreenTitle(pathname);
  useSafeTop();

  return (
    <header className="sticky top-0 z-40 bg-background/95 px-4 pb-3 pt-[max(env(safe-area-inset-top),var(--fa-safe-top,0px),0.75rem)] backdrop-blur md:hidden">
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-lg font-semibold">{screenTitle}</h1>
        <div className="flex shrink-0 gap-2">
          {/* Состояние синхронизации — и на телефоне: без него об ошибке
              связи узнавали, только зайдя в настройки. Пустое место, если
              синхронизация выключена и споров нет. */}
          <SyncStatusIndicator />
          <AmountsToggle className="border border-border" />
          <button
            type="button"
            aria-label={t("shell.search")}
            onClick={() => window.dispatchEvent(new Event("command-palette-open"))}
            className="flex size-11 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-foreground/[0.07]"
          >
            <Search className="size-[17px]" />
          </button>
          <Link
            href="/settings"
            aria-label={t("nav.settings")}
            className="flex size-11 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-foreground/[0.07]"
          >
            <Settings className="size-[17px]" />
          </Link>
        </div>
      </div>
    </header>
  );
}

// Four destinations with the round add button between the second and third —
// the layout from the design. The button reuses the existing quick-add dialog
// via the same event the setup checklist fires, so there is one add flow.
export function MobileBottomNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  const activeHref = activeNavHref(pathname);
  const { hidden } = useHiddenSections();
  const primaryItems = MOBILE_PRIMARY.map((item) => (hidden.has(item.href) ? FALLBACK_ITEM : item));

  function navItem(item: (typeof primaryItems)[number]) {
    const active = activeHref === item.href;
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-12 flex-1 flex-col items-center justify-center gap-[5px] px-0.5 py-2 text-[11.5px] font-medium transition-colors",
          active ? "text-primary" : "text-muted-foreground"
        )}
      >
        {/* Выбранный пункт чуть приподнимается: видно, куда перешли, ещё до
            того, как глаз дочитал подпись. */}
        <Icon
          className={cn(
            "size-[23px] transition-transform duration-200 ease-out",
            active && "-translate-y-0.5 scale-110"
          )}
          strokeWidth={active ? 1.9 : 1.6}
        />
        <span className="max-w-full truncate">{t(item.labelKey)}</span>
      </Link>
    );
  }

  return (
    <nav
      aria-label={t("set.sections")}
      className="fixed inset-x-0 bottom-0 z-50 flex items-center border-t bg-background px-1 pb-[max(env(safe-area-inset-bottom),0.625rem)] pt-2.5 md:hidden"
    >
      {primaryItems.slice(0, 2).map(navItem)}
      <button
        type="button"
        aria-label={t("qa.fabAria")}
        onClick={() => window.dispatchEvent(new Event("quick-add-open"))}
        // Lifted out of the bar so it reads as the one primary action. The ring
        // is the bar's own colour, which turns the overlap into a deliberate
        // notch instead of a circle that happens to sit on the edge.
        className={cn(FAB_RING, "-mt-7 flex size-14 shrink-0")}
      >
        <Plus className="size-6" strokeWidth={2.2} />
      </button>
      {primaryItems.slice(2).map(navItem)}
    </nav>
  );
}
