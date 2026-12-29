"use client";

import { Download, Printer } from "lucide-react";
import { startOfYear } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { apiClient } from "@/lib/api/client";
import { CashflowChart } from "@/components/charts/lazy";
import { PrintHeader } from "@/components/reports/print-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AnalyticsData, TransactionsPageData } from "@/lib/data";
import { formatCurrency, formatDate, formatDecimal, formatInputDate } from "@/lib/format";
import { buildPeriodReport, buildYoY } from "@/lib/reports/period-report";
import { countableRows } from "@/lib/transactions/transfers";
import { ExportService } from "@/services/export/ExportService";
import { createFileSystemAdapter } from "@/lib/files/createFileSystemAdapter";
import { useI18n } from "@/lib/i18n/context";
import { useDataVersion } from "@/hooks/use-data-version";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="pt-5 [overflow-wrap:anywhere]">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold">{value}</p>
      </CardContent>
    </Card>
  );
}

export function ReportView({
  analytics,
  netWorth,
  includeTransfers = false
}: {
  analytics: AnalyticsData;
  netWorth: number;
  includeTransfers?: boolean;
}) {
  const { t, locale } = useI18n();
  const currency = analytics.currency;
  const last = analytics.monthlyCashflow[analytics.monthlyCashflow.length - 1];

  return (
    <div className="space-y-4">
      <PrintHeader titleKey="rep.printTitle" />

      <div className="no-print flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t("rep.generated", {
            date: new Date().toLocaleDateString(locale === "en" ? "en-US" : "ru-RU")
          })}
        </p>
        <Button type="button" onClick={() => window.print()}>
          <Printer className="size-4" />
          {t("an.print")}
        </Button>
      </div>

      {/* По две на телефоне, как в «Обзоре» на всех остальных экранах: четыре
          карточки в столбик — это четыре экрана прокрутки ради четырёх чисел. */}
      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))]">
        <Stat label={t("rep.netWorth")} value={formatCurrency(netWorth, currency)} />
        <Stat
          label={t("rep.avgIncome")}
          value={formatCurrency(analytics.avgMonthlyIncome, currency)}
        />
        <Stat
          label={t("rep.avgExpense")}
          value={formatCurrency(analytics.avgMonthlyExpense, currency)}
        />
        <Stat label={t("rep.savingsRate")} value={`${Math.round(analytics.avgSavingsRate)}%`} />
      </div>

      {last && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("rep.lastMonth", { month: last.month })}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]">
            <div>
              <p className="text-xs text-muted-foreground">{t("rep.income")}</p>
              <p className="font-medium text-success">{formatCurrency(last.income, currency)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("rep.expense")}</p>
              <p className="font-medium text-destructive">
                {formatCurrency(last.expense, currency)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("rep.savingsPct", { pct: Math.round(last.savingsRate) })}
              </p>
              <p className="font-medium">{formatCurrency(last.savings, currency)}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {analytics.monthlyCashflow.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("rep.cashflowChart")}</CardTitle>
          </CardHeader>
          <CardContent>
            <CashflowChart data={analytics.monthlyCashflow} currency={currency} />
          </CardContent>
        </Card>
      )}

      {/* Две таблицы отчёта — структура расходов и поток по месяцам — стояли
          лентой одна под другой во всю ширину: на широком мониторе это метр
          пустоты справа от четырёх колонок цифр. Учитываем ширину каждой таблицы и размер шрифта. */}
      <div className="report-tables grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,29rem),1fr))]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("rep.structure")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveTable
              rows={analytics.topExpenseCategories}
              rowKey={(cat) => cat.categoryId}
              empty={<p className="text-sm text-muted-foreground">{t("rep.noExpenses")}</p>}
              columns={[
                {
                  header: t("rep.col.category"),
                  primary: true,
                  cell: (cat) => (
                    <span className="flex items-center gap-2">
                      <span
                        className="inline-block size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="min-w-0 break-words">{cat.category}</span>
                    </span>
                  )
                },
                {
                  header: t("rep.col.amount"),
                  align: "right",
                  cell: (cat) => formatCurrency(cat.total, currency)
                },
                {
                  header: t("rep.col.share"),
                  align: "right",
                  cell: (cat) => (
                    /* The share as a number and as a length: on paper the bar
                       is what makes the table readable at a glance. */
                    <span className="flex items-center justify-end gap-2">
                      <span className="h-2 w-16 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.min(100, Math.max(2, cat.share))}%`,
                            backgroundColor: cat.color
                          }}
                        />
                      </span>
                      <span className="num w-9 text-right text-muted-foreground">
                        {Math.round(cat.share)}%
                      </span>
                    </span>
                  )
                }
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("rep.cashflowByMonth")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveTable
              rows={analytics.monthlyCashflow}
              rowKey={(m) => m.month}
              columns={[
                { header: t("rep.col.month"), primary: true, cell: (m) => m.month },
                {
                  header: t("rep.income"),
                  align: "right",
                  cell: (m) => (
                    <span className="text-success">{formatCurrency(m.income, currency)}</span>
                  )
                },
                {
                  header: t("rep.expense"),
                  align: "right",
                  cell: (m) => (
                    <span className="text-destructive">{formatCurrency(m.expense, currency)}</span>
                  )
                },
                {
                  header: t("rep.savings"),
                  align: "right",
                  cell: (m) => formatCurrency(m.savings, currency)
                }
              ]}
            />
          </CardContent>
        </Card>
      </div>

      <ExtendedReport currency={currency} includeTransfers={includeTransfers} />
    </div>
  );
}

// Interactive report over an arbitrary date range with a year-over-year card and
// CSV export. Pulls recent history client-side (works in both web and desktop).
function ExtendedReport({
  currency,
  includeTransfers
}: {
  currency: string;
  includeTransfers: boolean;
}) {
  const dataVersion = useDataVersion();
  const { t } = useI18n();
  const fileSystem = useMemo(() => createFileSystemAdapter(), []);
  const [ledger, setLedger] = useState<{
    since: string;
    rows: TransactionsPageData["transactions"] | null;
  }>();
  const [from, setFrom] = useState(() => formatInputDate(startOfYear(new Date())));
  const [to, setTo] = useState(() => formatInputDate(new Date()));

  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const previousStart = `${Number(to.slice(0, 4)) - 1}-01-01`;
  const since = valid ? (from < previousStart ? from : previousStart) : "";
  const ready = ledger?.since === since && !!ledger.rows;

  useEffect(() => {
    if (!since) return;
    let cancelled = false;
    // A single ledger snapshot avoids a truncated year and a shifting page boundary during sync.
    void apiClient.get(`/transactions?limit=all&from=${since}`).then(
      result => { if (!cancelled) setLedger({ since, rows: result.transactions }); },
      () => { if (!cancelled) setLedger({ since, rows: null }); }
    );
    return () => { cancelled = true; };
  }, [dataVersion, since]);

  // The same choice the rest of the page follows: a transfer between own
  // accounts is not earning and not spending.
  const counted = useMemo(
    () => countableRows(ledger?.rows ?? [], includeTransfers),
    [ledger, includeTransfers]
  );
  const report = useMemo(() => buildPeriodReport(counted, from, to), [counted, from, to]);
  const yoy = useMemo(() => buildYoY(counted, Number(to.slice(0, 4)), to), [counted, to]);

  async function exportCsv() {
    const csv = new ExportService().reportToCsv(report);
    await fileSystem.saveTextFile(`report-${from}_${to}.csv`, csv, "text/csv;charset=utf-8");
    toast.success(t("rep.ext.exported"));
  }

  const pctClass = (value: number) =>
    value > 0 ? "text-destructive" : value < 0 ? "text-success" : "text-muted-foreground";
  const savingsPctClass = (value: number) => (value >= 0 ? "text-success" : "text-destructive");

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <CardTitle className="text-base">{t("rep.ext.title")}</CardTitle>
          <p className="no-print mt-1 text-sm text-muted-foreground">{t("rep.ext.desc")}</p>
          {/* The dates are controls on screen and a fact on paper. */}
          <p className="print-only mt-1 hidden text-sm text-muted-foreground">
            {t("rep.period", { from: formatDate(from), to: formatDate(to) })}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="rep-from" className="text-xs">
              {t("tx.from")}
            </Label>
            <Input
              id="rep-from"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rep-to" className="text-xs">
              {t("tx.to")}
            </Label>
            <Input
              id="rep-to"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="h-9"
            />
          </div>
          <Button variant="outline" size="sm" disabled={!ready} onClick={() => void exportCsv()}>
            <Download className="size-4" />
            {t("rep.ext.exportCsv")}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!ready ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t(!valid ? "annual.invalid" : ledger?.since === since ? "annual.failed" : "loading.generic")}
          </p>
        ) : <>
        <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))]">
          <ReportStat
            label={t("rep.income")}
            value={formatCurrency(report.totals.income, currency)}
          />
          <ReportStat
            label={t("rep.expense")}
            value={formatCurrency(report.totals.expense, currency)}
          />
          <ReportStat
            label={t("rep.savings")}
            value={formatCurrency(report.totals.savings, currency)}
          />
          <ReportStat
            label={t("rep.savingsRate")}
            value={`${formatDecimal(report.totals.savingsRate, 1)}%`}
          />
        </div>

        <div className="rounded-lg border p-4">
          <p className="text-sm font-medium">
            {t("rep.ext.yoy", { year: yoy.year, prev: yoy.year - 1 })}
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {t("annual.ytd", { date: formatDate(to) })}
            </span>
          </p>
          <div className="mt-3 grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]">
            <div>
              <p className="text-xs text-muted-foreground">{t("rep.income")}</p>
              <p className="font-medium">{formatCurrency(yoy.current.income, currency)}</p>
              <YoYChange
                pct={yoy.incomeChangePct}
                className={pctClass(-(yoy.incomeChangePct ?? 0))}
                prev={yoy.year - 1}
              />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("rep.expense")}</p>
              <p className="font-medium">{formatCurrency(yoy.current.expense, currency)}</p>
              <YoYChange
                pct={yoy.expenseChangePct}
                className={pctClass(yoy.expenseChangePct ?? 0)}
                prev={yoy.year - 1}
              />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t("rep.savings")}</p>
              <p className="font-medium">{formatCurrency(yoy.current.savings, currency)}</p>
              <YoYChange
                pct={yoy.savingsChangePct}
                className={savingsPctClass(yoy.savingsChangePct ?? 0)}
                prev={yoy.year - 1}
              />
            </div>
          </div>
        </div>
        </>}
      </CardContent>
    </Card>
  );
}

function ReportStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border p-3 [overflow-wrap:anywhere]">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
    </div>
  );
}

// Изменение к прошлому году. `null` — прошлого года нет (или величина в нём
// была нулём): процент от нуля ничего не значит, поэтому «—» и пояснение
// вместо «+100,0% к пред. году».
export function YoYChange({
  pct,
  className,
  prev
}: {
  pct: number | null;
  className: string;
  prev: number;
}) {
  const { t } = useI18n();
  if (pct === null) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="yoy-change">
        — {t("ui.rep.noPrevYear", { prev })}
      </p>
    );
  }
  return (
    <p className={`text-xs ${className}`} data-testid="yoy-change">
      {pct >= 0 ? "+" : ""}
      {formatDecimal(pct, 1)}% {t("rep.ext.vsPrevYear")}
    </p>
  );
}
