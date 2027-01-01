"use client";

import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Info,
  PiggyBank,
  Printer,
  TrendingDown,
  TrendingUp,
  Trophy
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { addMonths } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";

import { periodSummary } from "@/components/analytics/period-summary";
import { apiClient } from "@/lib/api/client";
import type { AnalyticsData, TransactionsPageData } from "@/lib/data";
import { buildCategoryTrends, type CategoryTrend } from "@/lib/analytics/category-trends";
import { todayDay } from "@/lib/transactions/date";
import { categoryLegend } from "@/lib/categories/breakdown";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { useChartMotion } from "@/hooks/use-chart-motion";
import { chartTooltipProps } from "@/components/charts/chart-tooltip";
import { ChartImage } from "@/components/charts/chart-image";
import { describeChart } from "@/components/charts/describe-chart";
import { chartAxisTick, chartGridProps, chartTokens } from "@/lib/charts/palette";
import { formatCurrency, formatDecimal, formatInputDate, formatDate } from "@/lib/format";
import { axisMoney } from "@/lib/charts/format";
import { useI18n } from "@/lib/i18n/context";
import { PrintHeader } from "@/components/reports/print-header";
import { Button } from "@/components/ui/button";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDataVersion } from "@/hooks/use-data-version";
import { InfoHint } from "@/components/info-hint";

export function AnalyticsView({
  data,
  transfers,
  includeTransfers = false
}: {
  data: AnalyticsData;
  /** Та же галка, что у остальной страницы: тренды по статьям слушаются её же. */
  includeTransfers?: boolean;
  /** The "count transfers" checkbox — shown on the same line as the print button. */
  transfers?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const motion = useChartMotion();
  const hidden = useAmountsHidden();
  const summary = periodSummary(data.monthlyCashflow);
  const current = data.monthlyCashflow.at(-1);
  const scope = `from=${data.from}&to=${data.to}&${includeTransfers ? "includeTransfers" : "excludeTransfers"}=1`;
  const money = (value: number) => formatCurrency(value, data.currency);
  const activity = summary.activeCount > 0;
  const TrendIcon =
    data.savingsRateTrend === "up"
      ? TrendingUp
      : data.savingsRateTrend === "down"
        ? TrendingDown
        : Info;
  const trendLabel =
    data.savingsRateTrend === "up"
      ? t("an.trend.up")
      : data.savingsRateTrend === "down"
        ? t("an.trend.down")
        : t("an.trend.stable");

  return (
    <div className="space-y-4">
      <PrintHeader titleKey="page.analytics.title" />

      <section className="space-y-2 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold">
            {formatDate(data.from, locale)} – {formatDate(data.to, locale)}
          </h2>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 print:hidden">
            {transfers}
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="size-4" />
              {t("an.print")}
            </Button>
          </div>
        </div>
        <Card
          className="grid items-center gap-3 p-4 sm:grid-cols-[1.1fr_2fr] sm:p-5"
          data-testid="analytics-period"
        >
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">{t("an.outcome")}</p>
            <p className="num mt-1 text-2xl font-semibold tracking-tight lg:text-3xl">
              {money(summary.net)}
            </p>
          </div>
          <div className="grid min-w-0 gap-1 border-t pt-2 sm:grid-cols-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
            {(["INCOME", "EXPENSE"] as const).map((type) => (
              <Link
                key={type}
                href={`/transactions?type=${type}&${scope}`}
                className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl py-1 text-sm transition-colors hover:bg-muted sm:block sm:p-2"
              >
                <span className="flex items-center gap-1 text-muted-foreground">
                  {t(type === "INCOME" ? "an.income" : "an.expense")}
                  <ChevronRight className="size-4 shrink-0 text-primary" />
                </span>
                <span
                  className={
                    type === "INCOME"
                      ? "num block text-lg font-semibold text-success"
                      : "num block text-lg font-semibold"
                  }
                >
                  {money(type === "INCOME" ? summary.income : summary.expense)}
                </span>
              </Link>
            ))}
          </div>
        </Card>
        {todayDay() < data.to && (
          <p className="text-xs text-muted-foreground">{t("an.periodNote")}</p>
        )}
      </section>
      <StatGrid
        title={t("an.averages", { count: summary.activeCount, total: data.monthlyCashflow.length })}
      >
        <StatTile
          label={t("an.avgIncome")}
          value={activity ? money(data.avgMonthlyIncome) : "—"}
          icon={ArrowDownLeft}
          tone="success"
        />
        <StatTile
          label={t("an.avgExpense")}
          value={activity ? money(data.avgMonthlyExpense) : "—"}
          icon={ArrowUpRight}
          tone="warning"
        />
        <StatTile
          label={t("an.avgSavings")}
          hint="tip.an.avgSavings"
          value={summary.hasIncome ? `${formatDecimal(data.avgSavingsRate, 1)}%` : "—"}
          icon={PiggyBank}
          tone={data.avgSavingsRate >= 0 ? "success" : "danger"}
        />
        <StatTile
          label={t("an.bestMonth")}
          hint="tip.an.bestMonth"
          value={summary.best}
          icon={Trophy}
        />
      </StatGrid>

      <div className="grid gap-4 [overflow-wrap:anywhere] lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              {t("an.monthTrend")}
              <InfoHint text="tip.an.monthTrend" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {summary.currentActive ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-sm text-muted-foreground">{t("an.expenseChange")}</p>
                  {summary.canCompareSpending ? (
                    <p
                      className={`num text-lg font-medium ${data.expenseChangePct > 0 ? "text-warning" : data.expenseChangePct < 0 ? "text-success" : ""}`}
                    >
                      {data.expenseChangePct > 0 ? "+" : ""}
                      {formatDecimal(data.expenseChangePct, 1)}%
                    </p>
                  ) : (
                    <p className="text-sm">{t("an.noBasis")}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-sm text-muted-foreground">{t("an.savingsRate")}</p>
                  {summary.canCompareRates ? (
                    <p className="inline-flex items-center gap-1 font-medium">
                      <TrendIcon className="size-4 text-primary" />
                      {trendLabel}
                    </p>
                  ) : (
                    <p className="text-sm">{t("an.noBasis")}</p>
                  )}
                </div>
                <p className="pt-1 text-xs leading-relaxed text-muted-foreground">
                  {t("an.partial")}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t("an.currentMissing")}</p>
            )}
            <a
              href="#compare-months"
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline print:hidden"
            >
              {t("cmp.title")}
              <ChevronRight className="size-4 shrink-0" />
            </a>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              {t("an.insights")}
              <InfoHint text="tip.an.insights" />
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {data.insights.map((insight) => {
              // Render money with the current visibility setting and base currency.
              // The cached server text may still contain the original amount.
              const negative = insight.id === "analytics-negative-cashflow";
              if (insight.id === "analytics-stable" && !summary.currentActive)
                return (
                  <p key={insight.id} className="text-sm text-muted-foreground">
                    {t("an.noBasis")}
                  </p>
                );
              const Icon =
                insight.severity === "SUCCESS"
                  ? CheckCircle2
                  : insight.severity === "WARNING" || insight.severity === "CRITICAL"
                    ? AlertTriangle
                    : Info;
              return (
                <div key={insight.id} className="min-w-0">
                  <div className="flex items-start gap-3">
                    <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <p className="text-sm font-medium">
                        {negative ? t("an.negativeNow") : insight.title}
                      </p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {negative && current
                          ? t("svc.an.negative.desc", { amount: money(Math.abs(current.savings)) })
                          : insight.description}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* Cashflow chart */}
      <Card>
        <CardHeader>
          <CardTitle>{t("an.cashflow6m")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ChartImage
            className="h-60 w-full sm:h-72"
            aria-label={t("an.cashflow6m")}
            description={describeChart(hidden, data.monthlyCashflow, (p) =>
              [
                p.month,
                `${t("an.income")} ${money(p.income)}`,
                `${t("an.expense")} ${money(p.expense)}`,
                `${t("an.savings")} ${money(p.savings)}`
              ].join(", ")
            )}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.monthlyCashflow}
                margin={{ top: 10, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid {...chartGridProps} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={chartAxisTick} />
                <YAxis
                  tickFormatter={(v) => (hidden ? "•••" : axisMoney(Number(v), locale))}
                  tickLine={false}
                  axisLine={false}
                  tick={chartAxisTick}
                  width={72}
                />
                <Tooltip
                  {...chartTooltipProps}
                  formatter={(value, name) => {
                    const labels: Record<string, string> = {
                      income: t("an.income"),
                      expense: t("an.expense"),
                      savings: t("an.savings")
                    };
                    return [
                      formatCurrency(Number(value), data.currency),
                      labels[String(name)] ?? String(name)
                    ];
                  }}
                />
                {/* The same three meanings carry the same three colours as on
                    the home screen. Hard-coded green/orange/blue here meant
                    income was one colour in one place and another elsewhere. */}
                <Bar
                  {...motion}
                  dataKey="income"
                  name="income"
                  fill={chartTokens.income}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  {...motion}
                  dataKey="expense"
                  name="expense"
                  fill={chartTokens.expense}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  {...motion}
                  dataKey="savings"
                  name="savings"
                  fill={chartTokens.primary}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartImage>

          {/* Three bars a month need saying which is which without hovering. */}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
            {(
              [
                ["an.income", chartTokens.income],
                ["an.expense", chartTokens.expense],
                ["an.savings", chartTokens.primary]
              ] as const
            ).map(([key, color]) => (
              <span key={key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
                {t(key)}
              </span>
            ))}
          </div>

          {/* Savings rate legend row */}
          <p className="mt-4 text-xs text-muted-foreground">{t("an.savingsRate")}</p>
          <div className="mt-1 grid grid-cols-3 gap-1 [overflow-wrap:anywhere] sm:grid-cols-6">
            {data.monthlyCashflow.map((m) => (
              <div key={m.month} className="text-center">
                <div className="text-xs text-muted-foreground">{m.month}</div>
                <div className="text-sm font-medium">
                  {m.income > 0 ? `${formatDecimal(m.savingsRate, 1)}%` : "—"}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Доходы, расходы и тренды — одной линией: слева то, что пришло, в
          середине то, куда ушло, справа — где траты выбились из привычного.
          Три карточки читаются вместе, и на широком экране им не нужно
          стоять друг под другом. На узком они по-прежнему идут столбиком. */}
      {activity && (
        <p className="text-sm text-muted-foreground print:hidden">{t("an.categoriesHelp")}</p>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <StructureCard
          title={t("an.structureIncome")}
          slices={data.topIncomeCategories}
          shareLabel={t("an.share")}
          otherLabel={t("section.other")}
          empty={t("an.noIncome6m")}
          currency={data.currency}
          includeTransfers={includeTransfers}
          linkType="INCOME"
          from={data.from}
          to={data.to}
        />
        <StructureCard
          title={t("an.structure")}
          slices={data.topExpenseCategories}
          shareLabel={t("an.share")}
          otherLabel={t("section.other")}
          empty={t("an.noData6m")}
          currency={data.currency}
          includeTransfers={includeTransfers}
          linkType="EXPENSE"
          from={data.from}
          to={data.to}
        />
        <CategoryTrendsSection currency={data.currency} includeTransfers={includeTransfers} />
      </div>
    </div>
  );
}

// One pie plus its legend. Used twice — for spending and for income — so the
// two structures are read the same way and cannot drift apart visually.
function StructureCard({
  title,
  slices,
  shareLabel,
  otherLabel,
  empty,
  currency,
  linkType,
  includeTransfers,
  from,
  to
}: {
  title: string;
  slices: AnalyticsData["topExpenseCategories"];
  shareLabel: string;
  otherLabel: string;
  empty: string;
  currency: string;
  /** Rows open the ledger filtered to this category and this side of it. */
  includeTransfers: boolean;
  linkType: "INCOME" | "EXPENSE";
  /**
   * The six months this card is drawn over. The link carries them, so the sum
   * of the rows the ledger shows is the sum the legend quotes — without them
   * the ledger answered with all of history under a figure about half a year.
   */
  from: string;
  to: string;
}) {
  const motion = useChartMotion();
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const hidden = useAmountsHidden();
  const shown = categoryLegend(slices, otherLabel);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {shown.length > 0 ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center xl:flex-col xl:items-stretch">
            <ChartImage
              className="mx-auto size-40 shrink-0 sm:mx-0 xl:mx-auto"
              aria-label={title}
              description={describeChart(hidden, shown, (p) =>
                `${p.category} ${formatCurrency(p.total, currency)}, ${formatDecimal(p.share, 1)}%`
              )}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    {...motion}
                    data={shown}
                    dataKey="share"
                    nameKey="category"
                    cx="50%"
                    cy="50%"
                    innerRadius="52%"
                    outerRadius="88%"
                    strokeWidth={2}
                  >
                    {shown.map((entry) => (
                      <Cell key={entry.categoryId} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    {...chartTooltipProps}
                    formatter={(value) => [hidden ? "•••" : `${formatDecimal(Number(value), 1)}%`, shareLabel]}
                  />
                </PieChart>
              </ResponsiveContainer>
            </ChartImage>
            <div className="min-w-0 flex-1 space-y-2">
              {(expanded ? slices : shown).map((cat) => {
                const row = (
                  <>
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                      <span
                        className="inline-block size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{cat.category}</span>
                      <span className="num ml-auto max-w-full text-muted-foreground [overflow-wrap:anywhere]">
                        {hidden ? "•••" : `${formatDecimal(cat.share, cat.share < 1 ? 1 : 0)}%`}
                      </span>
                      {cat.total > 0 ? (
                        <span className="num min-w-0 max-w-full font-medium [overflow-wrap:anywhere]">
                          {formatCurrency(cat.total, currency)}
                        </span>
                      ) : null}
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(cat.share, 100)}%`,
                          backgroundColor: cat.color
                        }}
                      />
                    </div>
                  </>
                );
                return cat.categoryId === "__rest__" ? (
                  <div key={cat.categoryId}>{row}</div>
                ) : (
                  <Link
                    key={cat.categoryId}
                    href={`/transactions?categoryId=${encodeURIComponent(cat.categoryId)}&type=${linkType}&from=${from}&to=${to}&${includeTransfers ? "includeTransfers" : "excludeTransfers"}=1`}
                    className="block min-h-11 rounded-md px-1 py-1 transition-colors hover:bg-muted/50"
                  >
                    {row}
                  </Link>
                );
              })}
              {slices.length > 6 && (
                <button
                  type="button"
                  className="min-h-11 w-full rounded-lg text-sm font-medium text-primary hover:bg-muted"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded
                    ? t("an.lessCategories")
                    : t("an.allCategories", { count: slices.length })}
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
        )}
      </CardContent>
    </Card>
  );
}

// Inline sparkline of monthly totals (no chart lib needed for a tiny mark).
function Sparkline({ values, color }: { values: number[]; color: string }) {
  const width = 88;
  const height = 26;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values
    .map((value, index) => {
      const x = index * step;
      const y = height - (value / max) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={width} height={height} className="shrink-0" aria-hidden>
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CategoryTrendsSection({
  currency,
  includeTransfers
}: {
  currency: string;
  includeTransfers: boolean;
}) {
  const dataVersion = useDataVersion();
  const { t } = useI18n();
  const [transactions, setTransactions] = useState<TransactionsPageData["transactions"]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const from = formatInputDate(addMonths(new Date(), -13));
        // Весь год, а не сто последних строк: при полусотне операций в месяц
        // сотня покрывала два месяца, и «обычно» считалось по огрызку.
        const result = await apiClient.get(`/transactions?limit=all&from=${from}`);
        if (!cancelled) setTransactions(result.transactions);
      } catch {
        /* offline / unavailable — section stays empty */
      }
    })();
    return () => {
      cancelled = true;
    };
    // Книга меняется и без нашего участия: её приносит синхронизация с другого
    // устройства. Без этой зависимости раздел остаётся с числами, прочитанными
    // при открытии, — и спорит с соседним экраном, читающим ту же книгу.
  }, [dataVersion]);

  // Строки /transactions — сырые, с обеими половинами переводов. Без галки
  // переводы не траты — как в /analytics, который рисует карточки рядом
  // (отсеивает их buildCategoryTrends по includeTransfers).
  const trends = useMemo(
    () =>
      buildCategoryTrends(transactions, {
        currentMonth: todayDay().slice(0, 7),
        includeTransfers
      }).slice(0, 8),
    [transactions, includeTransfers]
  );

  if (trends.length === 0) return null;
  const now = new Date();
  const through = formatInputDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("an.trends.title")}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2">
        <p className="text-sm text-muted-foreground">{t("an.trends.desc")}</p>
        {trends.map((trend: CategoryTrend) => (
          // Две строки вместо одной: в колонке рядом с круговыми диаграммами
          // название, линия, сумма и метка в ряд не помещались.
          <Link
            key={trend.categoryId}
            href={`/transactions?categoryId=${encodeURIComponent(trend.categoryId)}&type=EXPENSE&from=${todayDay(now).slice(0, 7)}-01&to=${through}&${includeTransfers ? "includeTransfers" : "excludeTransfers"}=1`}
            className="grid min-w-0 gap-1.5 rounded-lg px-2 py-2 hover:bg-muted/50"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-block size-3 shrink-0 rounded-full"
                style={{ backgroundColor: trend.color }}
              />
              <span className="min-w-0 flex-1 basis-[6em] font-medium [overflow-wrap:anywhere]">
                {trend.category}
              </span>
              <span className="num ml-auto max-w-full font-semibold [overflow-wrap:anywhere]">
                {formatCurrency(trend.currentTotal, currency)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Sparkline values={trend.monthly.map((m) => m.total)} color={trend.color} />
              <span className="text-xs text-muted-foreground">
                {t("an.trends.avg", { amount: formatCurrency(trend.averageTotal, currency) })}
              </span>
              {trend.anomaly === "high" ? (
                <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-1 text-xs font-medium text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                  <TrendingUp className="size-3" />
                  {t("an.trends.more", { pct: formatDecimal(Math.abs(trend.changePct), 0) })}
                </span>
              ) : trend.anomaly === "low" ? (
                <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-700 dark:bg-green-950 dark:text-green-300">
                  <TrendingDown className="size-3" />
                  {t("an.trends.less", { pct: formatDecimal(Math.abs(trend.changePct), 0) })}
                </span>
              ) : null}
            </div>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
