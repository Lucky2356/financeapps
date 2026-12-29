"use client";

import { holdingCost } from "@/lib/investments/lots";
import { Coins, HandCoins, TrendingUp, Wallet } from "lucide-react";

import { AnimatedValue } from "@/components/ui/animated-value";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { formatCurrency, formatDecimal } from "@/lib/format";
import { dayMove } from "@/lib/investments/day-move";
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
  const { t, locale } = useI18n();

  const cost = portfolio.reduce((sum, p) => sum + holdingCost(p), 0);
  const value = portfolio.reduce((sum, p) => sum + p.currentValue, 0);
  // Прибыль — сумма прибылей строк, а не «стоимость − вложено»: стоимость
  // облигации включает НКД, а прибыль считается по чистой цене. Разность
  // завышала её на весь накопленный купон и спорила с таблицей и итогами.
  const pnl = portfolio.reduce((sum, p) => sum + p.pnl, 0);
  const returnPct = cost > 0 ? (pnl / cost) * 100 : 0;
  // Весь доход: бумажный + с продаж + выплаты. Без данных — только бумажный.
  const totalIncome = totals ? totals.total : pnl / rubPerUnit;

  const { previous: dayBase, delta: dayAbs, percent: dayPct } = dayMove(portfolio, dayChangeByTicker);

  if (!detailed) {
    const values = history?.slice(-60).map(point => point.value) ?? [];
    const min = Math.min(...values);
    const span = Math.max(...values) - min;
    return (
      <section className="flex items-center justify-between gap-4 rounded-2xl bg-card px-4 py-4 sm:px-5 sm:py-5">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-sm text-muted-foreground">{t("inv.hero.value")}</p>
          <p className="num mt-1 text-[clamp(1.75rem,7vw,2.5rem)] font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]">
            <AnimatedValue text={formatCurrency(value / rubPerUnit, currency)} />
          </p>
          <p className="num mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="text-muted-foreground">{t("design.openResult")}</span>
            <span className={pnl >= 0 ? "font-semibold text-success" : "font-semibold text-destructive"}>
              {pnl >= 0 ? "+" : ""}{formatCurrency(pnl / rubPerUnit, currency)} ({formatDecimal(returnPct, 2)}%)
            </span>

          </p>
          <p className="num mt-1 text-sm text-muted-foreground">
            {t("inv.invested")} <span className="font-medium text-foreground">{formatCurrency(cost / rubPerUnit, currency)}</span>
            
          </p>
          {totals && (
            <p className="num mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>{locale === "en" ? "Realized P&L" : "Результат продаж"} <b className="font-medium text-foreground">{formatCurrency(totals.realized, currency)}</b></span>
              <span>{locale === "en" ? "Payouts" : "Выплаты"} <b className="font-medium text-foreground">{formatCurrency(totals.dividends, currency)}</b></span>
            </p>
          )}
          {dayBase > 0 && <p className="num mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="text-muted-foreground">{t("design.day")}</span>
            <span className={dayAbs >= 0 ? "text-success" : "text-destructive"}>
              {dayAbs >= 0 ? "+" : ""}{formatCurrency(dayAbs / rubPerUnit, currency)} ({formatDecimal(dayPct, 2)}%)
            </span>
          </p>}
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
