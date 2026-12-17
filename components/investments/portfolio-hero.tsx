"use client";

import { Coins, HandCoins, TrendingUp, Wallet } from "lucide-react";

import { AnimatedValue } from "@/components/ui/animated-value";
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
  detailed = false,
  history
}: {
  portfolio: InvestmentData["portfolio"];
  currency: string;
  rubPerUnit?: number;
  dayChangeByTicker: Map<string, number>;
  totals?: InvestmentData["totals"];
  detailed?: boolean;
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

  if (!detailed) {
    const values = history?.slice(-60).map(point => point.value) ?? [];
    const min = Math.min(...values);
    const span = Math.max(...values) - min;
    return (
      <section className="flex items-center justify-between gap-4 py-2 sm:py-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{t("inv.hero.value")}</p>
          <p className="num mt-1 text-[clamp(1.75rem,7vw,2.5rem)] font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]">
            <AnimatedValue text={formatCurrency(value / rubPerUnit, currency)} />
          </p>
          <p className="num mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className={pnl >= 0 ? "font-semibold text-success" : "font-semibold text-destructive"}>
              {pnl >= 0 ? "+" : ""}{formatCurrency(pnl / rubPerUnit, currency)} ({formatDecimal(returnPct, 2)}%)
            </span>
            <span className="text-muted-foreground">{t("design.result")}</span>
          </p>
          <p className="num mt-1 text-sm text-muted-foreground">
            {t("inv.invested")} {formatCurrency(cost / rubPerUnit, currency)}
            {dayBase > 0 && <> · {t("design.day")} {dayPct >= 0 ? "+" : ""}{formatDecimal(dayPct, 2)}%</>}
          </p>
        </div>
        {values.length > 1 && <svg viewBox="0 0 240 72" className="hidden h-20 w-1/3 shrink-0 text-primary sm:block" aria-hidden="true">
          <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"
            points={values.map((v,i) => [240*i/(values.length-1),span ? 68-(v-min)*64/span : 36].join(",")).join(" ")} />
        </svg>}
      </section>
    );
  }
  return (
    <>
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
