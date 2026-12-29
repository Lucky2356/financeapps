"use client";

import Link from "next/link";
import { CalendarRange, ChartPie, Eye, EyeOff, ChevronDown, ChevronUp, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { CashflowChart, ExpenseCategoryChart, NetWorthChart } from "@/components/charts/lazy";
import { DashboardForecastStrip } from "@/components/dashboard-forecast-strip";
import { DashboardOverview } from "@/components/dashboard-overview";
import { DistributeCashflow } from "@/components/dashboard/distribute-cashflow";
import { DailyAllowanceCard } from "@/components/dashboard/daily-allowance-card";
import { PaydayCard } from "@/components/dashboard/payday-card";
import { BankSuggestionsCard } from "@/components/bank/bank-suggestions-card";
import { MonthRecapButton, MonthRecapCard } from "@/components/dashboard/month-recap-card";
import { WatchdogCard } from "@/components/dashboard/watchdog-card";
import { WeekRecapCard } from "@/components/dashboard/week-recap-card";
import { EmergencyFundCard } from "@/components/dashboard/emergency-fund-card";
import { NetWorthBreakdownCard } from "@/components/dashboard/net-worth-breakdown";
import { MetricCard } from "@/components/metric-card";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { AmountDrilldown } from "@/components/drilldown/amount-drilldown";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { transfersQuery, useIncludeTransfers } from "@/hooks/use-include-transfers";
import { legendColumns } from "@/lib/charts/legend";
import {
  DEFAULT_LAYOUT,
  isHidden,
  moveWidget,
  normalizeLayout,
  toggleWidget,
  type DashboardLayout,
  type DashboardWidget
} from "@/lib/dashboard/layout";
import { formatCurrency } from "@/lib/format";
import { periodRange } from "@/lib/transactions/filter-chips";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import type { DashboardData, ForecastData } from "@/types/finance";
import { InfoHint } from "@/components/info-hint";

const LAYOUT_KEY = "dashboard-layout";

// Client wrapper: re-fetches dashboard + forecast from the active API client
// (LocalApiClient on desktop) so the page shows real data instead of the empty
// snapshot baked into the static export. Widgets render in a user-configurable
// order with show/hide, persisted per device in localStorage.
export function DashboardClient({
  initialData,
  initialForecast
}: {
  initialData: DashboardData;
  initialForecast: ForecastData;
}) {
  const { t } = useI18n();
  // The home screen follows the same choice as the reports: a transfer between
  // own accounts is not income and not spending, so it does not get to be the
  // largest slice of both rings at once. The checkbox itself lives in the
  // analytics section — this screen is a summary, not a place to fiddle.
  // Свой выбор у главной — из настроек, а не галка отчётов.
  const [includeTransfers] = useIncludeTransfers("home");
  // `ready` — пришёл первый настоящий ответ. До него `data` — заготовка сборки
  // (lib/data.ts): нули и русские подписи. Первое открытие показывало их
  // около секунды — «0 ₽» на месте баланса, по-русски в английском приложении.
  // Пока ответа нет, плитки рисуются заглушками той же формы.
  const { data, ready } = useApiPageData(
    initialData,
    `/dashboard${transfersQuery(includeTransfers)}`
  );
  const { data: forecast, ready: forecastReady } = useApiPageData(initialForecast, "/forecast");
  const [layout, setLayout] = useState<DashboardLayout>(DEFAULT_LAYOUT);
  // Which slice of the rings is being looked into. Both rings cover the month
  // in progress, so the period is the same for every one of them.
  const [drill, setDrill] = useState<{ title: string; categoryIds: string[] } | null>(null);
  const month = periodRange("thisMonth");

  useEffect(() => {
    let saved: DashboardLayout | null = null;
    try {
      const raw = localStorage.getItem(LAYOUT_KEY);
      if (raw) saved = normalizeLayout(JSON.parse(raw));
    } catch {
      saved = null;
    }
    if (saved) void Promise.resolve().then(() => setLayout(saved));
  }, []);

  function persist(next: DashboardLayout) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
  }

  const freeCash = data.metrics.find((metric) => metric.key === "freeCash");
  const showDistribute = freeCash?.tone === "success";

  const inlineAllowance = layout.order[0] === "overview" && layout.order[1] === "allowance" &&
    !isHidden(layout, "overview") && !isHidden(layout, "allowance");
  const reportLinks = useMemo(() => (
    <div data-testid="report-links" className="flex flex-wrap items-center justify-between gap-1 sm:justify-end sm:gap-4">
        {!isHidden(layout, "charts") && (
          <button type="button" className="inline-flex min-h-10 items-center gap-1.5 px-1 text-sm font-medium text-primary hover:underline"
            onClick={() => document.getElementById("expense-categories")?.scrollIntoView({ block: "start" })}>
            <ChartPie aria-hidden className="size-4" />{t("rev.categories")}
          </button>
        )}
        <MonthRecapButton currency={data.currency} />
        <Link href="/reports" aria-label={t("annual.open")} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-medium text-primary hover:underline">
          <CalendarRange aria-hidden className="size-4" />
          <span className="sm:hidden">{t("annual.year")}</span>
          <span className="hidden sm:inline">{t("annual.open")}</span>
        </Link>
      </div>
  ), [layout, data.currency, t]);
  const recaps = useMemo(() => (
    <>
      <MonthRecapCard currency={data.currency} />
      <WeekRecapCard currency={data.currency} />
    </>
  ), [data.currency]);
  const spending = useMemo(() => (
    <div className="grid items-start gap-2 lg:grid-cols-2 lg:gap-3 [&>*:only-child]:col-span-full">
      <DailyAllowanceCard currency={data.currency} />
      {data.hasAccounts && <PaydayCard currency={data.currency} />}
    </div>
  ), [data.currency, data.hasAccounts]);
  // Each widget's rendered content; null when its own precondition isn't met.
  const widgets = useMemo<Record<DashboardWidget, ReactNode>>(
    () => ({
      allowance: inlineAllowance ? null : spending,
      watchdog: <WatchdogCard currency={data.currency} />,
      overview: (
        <DashboardOverview
          includeTransfers={includeTransfers}
          data={data}
          loading={!ready}
          afterCapital={inlineAllowance ? spending : null}
          reportLinks={reportLinks}
          recaps={recaps}
        />
      ),
      forecast: forecastReady ? (
        <DashboardForecastStrip forecast={forecast} />
      ) : (
        <WidgetSkeleton className="h-64" />
      ),
      emergencyFund: ready ? (
        <EmergencyFundCard fund={data.emergencyFund} currency={data.currency} />
      ) : (
        <WidgetSkeleton className="h-40" />
      ),
      netWorth:
        data.netWorthTrend.length >= 2 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                {t("dash.netWorthTrend")}
                <InfoHint text="tip.dash.netWorthTrend" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <NetWorthChart currency={data.currency} data={data.netWorthTrend} />
              <NetWorthBreakdownCard breakdown={data.netWorthBreakdown} currency={data.currency} />
            </CardContent>
          </Card>
        ) : null,
      metrics: (
        <section className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {data.metrics.map((metric) => (
            <MetricCard key={metric.key ?? metric.title} metric={metric} loading={!ready} />
          ))}
        </section>
      ),
      charts: !ready ? (
        <section id="expense-categories" className="scroll-mt-24 space-y-4">
          <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
            <WidgetSkeleton className="h-80" />
            <WidgetSkeleton className="h-80" />
          </div>
          <WidgetSkeleton className="h-80" />
        </section>
      ) : (
        <section id="expense-categories" className="scroll-mt-24 space-y-4">
          {/* Two halves of the same month, side by side: what came in and what
              went out. Reading one without the other only tells half a story. */}
          <div className="stagger grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
            <CategoryBreakdownCard
              title={t("dash.categoryExpenses")}
              empty={t("dash.categoryExpenses.empty")}
              data={data.categoryExpenses}
              currency={data.currency}
              kind="EXPENSE" includeTransfers={includeTransfers}
              onDrill={setDrill}
            />
            <CategoryBreakdownCard
              title={t("dash.categoryIncome")}
              empty={t("dash.categoryIncome.empty")}
              data={data.categoryIncome}
              currency={data.currency}
              kind="INCOME" includeTransfers={includeTransfers}
              onDrill={setDrill}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t("dash.incomeExpenseByMonth")}</CardTitle>
            </CardHeader>
            <CardContent>
              <CashflowChart currency={data.currency} data={data.monthlyCashflow} />
            </CardContent>
          </Card>
        </section>
      )
    }),
    [data, forecast, ready, forecastReady, t, inlineAllowance, includeTransfers, spending, reportLinks, recaps]
  );

  const starting = ready && data.hasAccounts === false && data.hasEntries === false;
  const setup = ready && (
    <SetupChecklist hasAccounts={!!data.hasAccounts} hasEntries={!!data.hasEntries} />
  );

  return (
    <>
      {starting && setup}
      <BankSuggestionsCard currency={data.currency} />
      {isHidden(layout, "overview") && reportLinks}
      {layout.order.map((widget) => {
        if (isHidden(layout, widget)) return null;
        const content = widgets[widget];
        if (!content) return null;
        return <div key={widget}>{content}</div>;
      })}

      {isHidden(layout, "overview") && recaps}
      {ready && showDistribute && freeCash && !isHidden(layout, "overview") ? (
        <DistributeCashflow freeCashflowLabel={freeCash.value} />
      ) : null}

      {!starting && setup}

      <div className="flex justify-end">
        <CustomizeDialog layout={layout} onChange={persist} />
      </div>

      {/* A slice of the ring, opened out into the operations it is made of. */}
      <AmountDrilldown
        open={drill !== null}
        onOpenChange={(next) => {
          if (!next) setDrill(null);
        }}
        showLedger
        title={drill?.title ?? ""}
        query={
          drill
            ? new URLSearchParams({
                from: month?.from ?? "",
                to: month?.to ?? "",
                categoryId: drill.categoryIds.join(",")
              }).toString()
            : ""
        }
        excludeTransfers={!includeTransfers}
        currency={data.currency}
      />
    </>
  );
}

// Заглушка блока главной на время первого чтения — той же высоты, что блок,
// чтобы содержимое, придя, не сдвигало экран.
function WidgetSkeleton({ className }: { className?: string }) {
  return <Skeleton data-testid="widget-skeleton" className={cn("w-full rounded-lg", className)} />;
}

// A pie plus its legend — the same block for income and for spending, so the
// two read as one comparison rather than two unrelated charts.
function CategoryBreakdownCard({
  title,
  empty,
  data,
  currency,
  kind, includeTransfers, onDrill
}: {
  kind: "INCOME" | "EXPENSE";
  includeTransfers: boolean;
  title: string;
  empty: string;
  onDrill: (target: { title: string; categoryIds: string[] }) => void;
  data: DashboardData["categoryExpenses"];
  currency: string;
}) {
  const { t } = useI18n();
  const month = periodRange("thisMonth");
  const journal = new URLSearchParams({ type: kind, from: month?.from ?? "", to: month?.to ?? "" });
  journal.set(includeTransfers ? "includeTransfers" : "excludeTransfers", "1");
  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <Card data-testid="breakdown-card">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{title}</CardTitle>
          <Link className="inline-flex min-h-10 items-center text-sm font-medium text-primary hover:underline" href={`/transactions?${journal}`}>{t("rev.journal")} →</Link>
        </div>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
        ) : (
          <>
            <ExpenseCategoryChart currency={currency} data={data} onSlice={(index: number) => {
              const item = data[index];
              if (item?.categoryId) onDrill({ title: item.name, categoryIds: [item.categoryId] });
            }} />
            <p className="text-center text-xs text-muted-foreground">{t("ux.categoryHint")}</p>
            {/* Every slice drawn gets a line here. The legend used to stop at
                six, so a category could sit in the ring — with its own colour
                and its own share of the money — and be nowhere in the list
                explaining what the colours mean.
                The order reads DOWN the left column and then down the right,
                largest first. A two-column CSS grid fills across instead, which
                put the second-largest category at the top of the right column
                and the third at the left of row two — so neither column was a
                ranking, and the eye had to zig-zag to find the next amount.
                Two explicit stacks make the halves themselves the columns; on a
                phone they sit one under the other and the whole list is still
                one descending run. */}
            <div
              className="mt-2 grid gap-x-6 gap-y-2 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))]"
              data-testid="breakdown-legend"
            >
              {legendColumns(data).map((column, index) => (
                <div key={index} className="space-y-2">
                  {column.map((item) => (
                    <button
                      key={item.categoryId ?? item.name}
                      type="button"
                      disabled={!item.categoryId}
                      title={item.categoryId ? t("drill.open") : undefined}
                      onClick={() =>
                        item.categoryId &&
                        onDrill({ title: item.name, categoryIds: [item.categoryId] })
                      }
                      className="relative flex flex-wrap min-h-11 w-full items-center justify-between gap-2 rounded-lg px-1 pb-2 pt-1.5 text-left text-sm transition-colors enabled:cursor-pointer enabled:hover:bg-muted/60 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span aria-hidden className="absolute inset-x-1 bottom-0 h-1 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full" style={{ backgroundColor: item.fill, width: (total > 0 ? item.value / total * 100 : 0) + "%" }} />
                      </span>
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.fill }}
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere] text-primary underline-offset-4 group-hover:underline">{item.name}</span>
                      </span>
                      <span className="ml-auto flex max-w-full flex-wrap items-baseline justify-end gap-1.5 [overflow-wrap:anywhere]">
                        <span className="num font-medium">
                          {formatCurrency(item.value, currency)}
                        </span>
                        {/* The share is the thing the ring is drawn to show; without
                            it the legend only repeats what the tooltip says. */}
                        <span className="num w-9 text-right text-xs text-muted-foreground">
                          {total > 0 ? `${Math.round((item.value / total) * 100)}%` : ""}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CustomizeDialog({
  layout,
  onChange
}: {
  layout: DashboardLayout;
  onChange: (next: DashboardLayout) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <SlidersHorizontal className="size-4" />
          {t("dash.customize")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("dash.customize.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          {layout.order.map((widget, index) => {
            const hidden = isHidden(layout, widget);
            return (
              <div
                key={widget}
                className="flex items-center justify-between gap-2 rounded-lg border p-2"
              >
                <span className={hidden ? "text-sm text-muted-foreground" : "text-sm font-medium"}>
                  {t(`dash.widget.${widget}`)}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={index === 0}
                    aria-label={t("dash.moveUp")}
                    onClick={() => onChange(moveWidget(layout, widget, -1))}
                  >
                    <ChevronUp className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={index === layout.order.length - 1}
                    aria-label={t("dash.moveDown")}
                    onClick={() => onChange(moveWidget(layout, widget, 1))}
                  >
                    <ChevronDown className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label={hidden ? t("dash.show") : t("dash.hide")}
                    onClick={() => onChange(toggleWidget(layout, widget))}
                  >
                    {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
