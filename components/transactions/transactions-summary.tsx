"use client";

import { ArrowDownLeft, ArrowUpRight, Scale, Tag } from "lucide-react";

import { HeroCard } from "@/components/ui/hero-card";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import type { DashboardData } from "@/types/finance";

// Only the three fields this block reads — the endpoint returns the whole
// dashboard payload, but naming the slice keeps the empty fallback honest.
type Summary = Pick<DashboardData, "currency" | "monthlyCashflow" | "categoryExpenses">;

const EMPTY: Summary = { currency: "RUB", monthlyCashflow: [], categoryExpenses: [] };

// Head of the operations screen: this month's spending against last month's,
// with the month's flow underneath. Built from the dashboard endpoint, which
// already aggregates whole months — the operations list itself is paginated and
// would only see a page of them.
export function TransactionsSummary() {
  const { t } = useI18n();
  // Пока первое чтение не вернулось — заглушки вместо «0 ₽» (см. HeroCard).
  const { data, ready } = useApiPageData(EMPTY, "/dashboard");
  const loading = !ready;
  const currency = data.currency;

  const months = data.monthlyCashflow;
  const current = months[months.length - 1];
  const previous = months[months.length - 2];
  const income = current?.income ?? 0;
  const expense = current?.expense ?? 0;
  const changePercent =
    previous && previous.expense > 0
      ? ((expense - previous.expense) / previous.expense) * 100
      : null;
  const biggest = [...data.categoryExpenses].sort((a, b) => b.value - a.value)[0];

  return (
    <details onToggle={event => {
      const section = event.currentTarget;
      if (section.open && window.innerWidth < 768) section.scrollIntoView({ block: "start" });
    }} className="scroll-mt-20 group min-w-0 rounded-xl border bg-card px-2 sm:px-3 open:pb-3" data-testid="month-summary">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm">
        <span className="font-medium"><span className="sm:hidden">{t("ux.brief")}</span><span className="hidden sm:inline">{t("ux.summary")}</span> <span className="inline-block text-primary group-open:rotate-180">⌄</span></span>
        <span className="num hidden lg:block text-right text-xs text-muted-foreground">{loading ? null : <><span className="hidden sm:inline">{t("tx.hero.label")} · </span>{formatCurrency(expense, currency)}</>}</span>
      </summary>
      <HeroCard
        label={t("tx.hero.label")}
        value={formatCurrency(expense, currency)}
        caption={t("tx.hero.caption")}
        changePercent={changePercent}
        higherIsBetter={false}
        trend={months.map((month) => month.expense)}
        loading={loading}
      />
      <StatGrid title={t("dash.widget.overview")}>
        <StatTile
          loading={loading}
          label={t("tx.tile.income")}
          value={formatCurrency(income, currency)}
          caption={t("tx.hero.caption")}
          icon={ArrowDownLeft}
          tone="success"
        />
        <StatTile
          loading={loading}
          label={t("tx.tile.expense")}
          value={formatCurrency(expense, currency)}
          caption={t("tx.hero.caption")}
          icon={ArrowUpRight}
          tone="warning"
        />
        <StatTile
          loading={loading}
          label={t("tx.tile.net")}
          hint="tip.tx.tile.net"
          value={formatCurrency(income - expense, currency)}
          caption={t("tx.tile.netCaption")}
          icon={Scale}
          tone={income - expense >= 0 ? "success" : "danger"}
        />
        <StatTile
          loading={loading}
          label={t("tx.tile.biggest")}
          value={biggest ? formatCurrency(biggest.value, currency) : "—"}
          caption={loading ? undefined : biggest ? biggest.name : t("tx.tile.biggestNone")}
          icon={Tag}
        />
      </StatGrid>
      <button type="button" className="mt-2 min-h-11 w-full rounded-md bg-muted text-sm font-medium text-primary md:hidden" onClick={event => {
        const panel = event.currentTarget.closest("details");
        if (panel) panel.open = false;
        const list = document.querySelector<HTMLElement>("[data-testid=tx-filters]") ?? document.querySelector<HTMLElement>("#main-content");
        list?.scrollIntoView({ block: "start" });
        list?.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
      }}>{t("ux.rows")} ↑</button>
    </details>
  );
}
