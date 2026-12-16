"use client";

import { Coins, HandCoins, TrendingUp, Wallet } from "lucide-react";

import { HeroCard } from "@/components/ui/hero-card";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { formatCurrency, formatDecimal } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import type { InvestmentData } from "@/types/finance";

// The head of the investments screen, in the same shape as every other screen:
// market value with today's move beside it, then the four supporting figures.
// The maths is unchanged from the flat summary this replaced, except P&L (below).
export function PortfolioHero({
  portfolio,
  currency,
  rubPerUnit = 1,
  dayChangeByTicker,
  totals,
  history
}: {
  portfolio: InvestmentData["portfolio"];
  currency: string;
  rubPerUnit?: number;
  dayChangeByTicker: Map<string, number>;
  totals?: InvestmentData["totals"];
  history?: InvestmentData["history"];
}) {
  const { t } = useI18n();

  const cost = portfolio.reduce((sum, p) => sum + p.quantity * p.averageBuyPrice, 0);
  const value = portfolio.reduce((sum, p) => sum + p.currentValue, 0);
  // Прибыль — сумма прибылей строк, а не «стоимость − вложено»: стоимость
  // облигации включает НКД, а прибыль считается по чистой цене. Разность
  // завышала её на весь накопленный купон и спорила с таблицей и итогами.
  const pnl = portfolio.reduce((sum, p) => sum + p.pnl, 0);
  const returnPct = cost > 0 ? (pnl / cost) * 100 : 0;
  // Весь доход: бумажный + с продаж + выплаты. Без данных — только бумажный.
  const totalIncome = totals ? totals.total : pnl;

  // Today's absolute move = Σ position value × its day-change%; only positions
  // with a known day-change contribute (best-effort, from board/watchlist).
  let dayAbs = 0;
  let dayBase = 0;
  for (const p of portfolio) {
    const ch = dayChangeByTicker.get(p.ticker);
    if (ch === undefined) continue;
    dayAbs += p.currentValue * (ch / 100);
    dayBase += p.currentValue;
  }
  const dayPct = dayBase > 0 ? (dayAbs / dayBase) * 100 : 0;

  return (
    <>
      <HeroCard
        label={t("inv.hero.value")}
        value={formatCurrency(value / rubPerUnit, currency)}
        caption={t("inv.hero.caption", { count: portfolio.length })}
        changePercent={dayBase > 0 ? dayPct : null}
        // Спарклайн — из снимков по дням. Раньше сюда шли стоимости позиций
        // подряд, и «график» рисовал не время, а порядок бумаг в списке.
        trend={history && history.length >= 2 ? history.slice(-60).map((p) => p.value) : undefined}
      />
      <StatGrid title={t("dash.widget.overview")}>
        <StatTile
          label={t("inv.pnlLabel")}
          hint="tip.inv.pnlLabel"
          value={`${pnl >= 0 ? "+" : ""}${formatCurrency(pnl / rubPerUnit, currency)}`}
          caption={t("inv.tile.pnlPct", {
            pct: `${pnl >= 0 ? "+" : ""}${formatDecimal(returnPct, 1)}`
          })}
          icon={TrendingUp}
          tone={pnl >= 0 ? "success" : "danger"}
        />
        <StatTile
          label={t("inv.invested")}
          hint="tip.inv.invested"
          value={formatCurrency(cost / rubPerUnit, currency)}
          caption={t("inv.tile.investedCaption")}
          icon={Coins}
        />
        <StatTile
          label={t("inv.tile.total")}
          hint="tip.inv.tile.total"
          value={`${totalIncome >= 0 ? "+" : ""}${formatCurrency(totalIncome, currency)}`}
          caption={t("inv.tile.totalCaption", {
            payouts: formatCurrency(totals?.dividends12m ?? 0, currency)
          })}
          icon={HandCoins}
          tone={totalIncome >= 0 ? "success" : "danger"}
        />
        <StatTile
          label={t("inv.tile.today")}
          hint="tip.inv.tile.today"
          value={dayBase > 0 ? `${dayAbs >= 0 ? "+" : ""}${formatCurrency(dayAbs / rubPerUnit, currency)}` : "—"}
          caption={
            dayBase > 0
              ? `${dayPct >= 0 ? "+" : ""}${formatDecimal(dayPct, 2)}%`
              : t("inv.tile.todayNone")
          }
          icon={Wallet}
          tone={dayBase > 0 ? (dayAbs >= 0 ? "success" : "danger") : "default"}
        />
      </StatGrid>
    </>
  );
}
