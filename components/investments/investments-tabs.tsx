"use client";

import { HandCoins, LayoutDashboard, PieChart, Store } from "lucide-react";

import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

// Three plain tabs with icons: Overview (everything that matters at a glance),
// Market (search + watchlist + picker) and Analytics (deeper breakdowns).
// Четыре вкладки — по вопросам, которые задают: «сколько у меня», «сколько
// я на этом заработал», «как устроен портфель», «что купить».
export const TABS = [
  { id: "overview", labelKey: "inv.tab.overview", icon: LayoutDashboard },
  { id: "income", labelKey: "inv.tab.income", icon: HandCoins },
  { id: "analytics", labelKey: "inv.tab.analytics", icon: PieChart },
  { id: "market", labelKey: "inv.tab.market", icon: Store }
] as const;
export type TabId = (typeof TABS)[number]["id"];

export function InvestmentsTabBar({
  activeTab,
  onSelect
}: {
  activeTab: TabId;
  onSelect: (id: TabId) => void;
}) {
  const { t } = useI18n();
  return (
    <div
      data-testid="section-tabs"
      className="flex items-end justify-between border-b sm:justify-start sm:gap-7"
    >
      {TABS.map((tab) => {
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={activeTab === tab.id}
            onClick={() => onSelect(tab.id)}
            className={cn(
              "min-h-11 border-b-2 text-[13px] font-medium transition-colors sm:text-sm",
              activeTab === tab.id
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <span className="truncate">{t(tab.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}
