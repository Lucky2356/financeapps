"use client";

import { format } from "date-fns";
import { enUS, ru } from "date-fns/locale";
import { AlertTriangle, CalendarDays, Gauge, Wallet } from "lucide-react";

import { effectiveLimit } from "@/lib/budget-rollover";
import { BudgetMonthPicker, BudgetProgress } from "@/components/budgets/budget-controls";
import { addBooked, roundMoney } from "@/lib/utils";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { useApiPageData } from "@/hooks/use-api-page-data";
import type { BudgetsPageData } from "@/lib/data";
import { formatCurrency, paymentCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";

/** Days left in the current month, today included. */
function daysLeftInMonth(): number {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.max(1, last - now.getDate() + 1);
}

// Head of the budgets screen: how much of the month's limit is gone, and what
// that leaves per remaining day.
//
// Месяц общий с редактором категорий (BudgetsScreen). «Сколько можно в день»
// имеет смысл только для идущего месяца: у прошедшего дней не осталось, и на
// месте плитки — сколько в среднем уходило в день (плиток всегда четыре).
export function BudgetsSummary({
  data,
  month,
  onMonthChange
}: {
  data: BudgetsPageData;
  month?: string;
  onMonthChange?: (month: string) => void;
}) {
  const { t, locale } = useI18n();
  const currentMonth = format(new Date(), "yyyy-MM");
  const selected = month ?? currentMonth;
  const isCurrent = selected === currentMonth;
  // Пока первое чтение не вернулось — заглушки вместо «0 ₽» (см. HeroCard).
  const { data: pageData, ready } = useApiPageData(data, `/budgets?month=${selected}`);
  const loading = !ready;
  const currency = pageData.currency;

  const withLimit = pageData.budgets.filter((budget) => budget.limitAmount > 0);
  const limit = withLimit.reduce(
    (sum, budget) => addBooked(sum, effectiveLimit(budget.limitAmount, budget.rolloverAmount ?? 0)),
    0
  );
  const spent = withLimit.reduce((sum, budget) => addBooked(sum, budget.spent), 0);
  const left = roundMoney(limit - spent);
  const exceeded = withLimit.filter((budget) => budget.isExceeded);
  const future = selected > currentMonth;
  const [year, monthNumber] = selected.split("-").map(Number);
  const daysInSelected = new Date(year, monthNumber, 0).getDate();
  const monthLabel = format(new Date(year, monthNumber - 1, 1), "LLLL yyyy", {
    locale: locale === "en" ? enUS : ru
  });

  return (
    <section className="budget-summary overflow-hidden rounded-2xl bg-card [overflow-wrap:anywhere] [&_.stat-group>div:first-child]:mb-0 [&_h2]:sr-only [&_[data-testid=stat-grid]]:gap-px [&_[data-testid=stat-grid]]:border-t [&_[data-testid=stat-grid]]:bg-border/60 [&_[data-testid=stat-grid]>div]:rounded-none [&_[data-testid=stat-grid]>div]:py-3">
      <div className="grid gap-3 p-4 sm:p-5" aria-busy={loading}>
        <div className="budget-month flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <span className="block text-sm text-muted-foreground">{t("bud.hero.label")}</span>
            {loading || limit > 0 ? (
              <strong className="num block text-3xl tracking-tight sm:text-4xl">
                {loading ? "—" : formatCurrency(spent, currency)}
              </strong>
            ) : (
              <p className="text-sm">{t("bud.start")}</p>
            )}
          </div>
          {onMonthChange ? (
            <BudgetMonthPicker month={selected} onChange={onMonthChange} />
          ) : (
            <span className="text-sm text-muted-foreground first-letter:uppercase">
              {monthLabel}
            </span>
          )}
        </div>
        {limit > 0 && !loading && (
          <BudgetProgress label={t("bud.hero.label")} spent={spent} limit={limit} summary />
        )}
      </div>
      {(loading || limit > 0) && (
        <StatGrid title={t("dash.widget.overview")}>
          <StatTile
            loading={loading}
            label={t("bud.tile.limit")}
            hint="tip.bud.tile.limit"
            value={formatCurrency(limit, currency)}
            caption={loading ? undefined : t("bud.tile.limitCaption", { count: withLimit.length })}
            icon={Gauge}
          />
          <StatTile
            loading={loading}
            label={t(left < 0 ? "bud.over" : "bud.tile.left")}
            hint="tip.bud.tile.left"
            value={paymentCurrency(Math.abs(left), currency)}
            caption={t(isCurrent ? "bud.tile.leftCaption" : "bud.tile.leftCaptionPast")}
            icon={Wallet}
            tone={left >= 0 ? "success" : "danger"}
          />
          {isCurrent || future ? (
            <StatTile
              loading={loading}
              label={t(future ? "bud.future" : "bud.tile.perDay")}
              hint="tip.bud.tile.perDay"
              value={formatCurrency(
                Math.floor(
                  Math.round(Math.max(0, left) * 100) /
                    (future ? daysInSelected : daysLeftInMonth())
                ) / 100,
                currency
              )}
              caption={
                future
                  ? t("bud.tile.perDayPastCaption", { days: daysInSelected })
                  : t("bud.tile.perDayCaption", { days: daysLeftInMonth() })
              }
              icon={CalendarDays}
            />
          ) : (
            <StatTile
              loading={loading}
              label={t("bud.tile.perDayPast")}
              value={formatCurrency(Math.round(spent / daysInSelected), currency)}
              caption={t("bud.tile.perDayPastCaption", { days: daysInSelected })}
              icon={CalendarDays}
            />
          )}
          <StatTile
            loading={loading}
            label={t("bud.tile.exceeded")}
            value={String(exceeded.length)}
            caption={loading ? undefined : (exceeded[0]?.category ?? t("bud.tile.exceededNone"))}
            icon={AlertTriangle}
            tone={exceeded.length > 0 ? "danger" : "default"}
          />
        </StatGrid>
      )}
    </section>
  );
}
