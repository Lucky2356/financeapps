"use client";

// «Итоги года» в «Отчётах»: год одним взглядом (lib/analytics/year-recap.ts).

import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Landmark, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useApiPageData } from "@/hooks/use-api-page-data";
import type { YearRecap } from "@/lib/analytics/year-recap";
import { formatCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { areAmountsHidden } from "@/lib/preferences";
import { cn, roundMoney } from "@/lib/utils";

const thisYear = () => new Date().getFullYear();

const EMPTY: YearRecap = {
  year: thisYear(),
  partial: true,
  income: 0,
  expense: 0,
  saved: 0,
  savedRate: null,
  previous: null,
  months: [],
  best: null,
  worst: null,
  top: [],
  biggest: null,
  capital: { start: 0, end: 0 },
  cushion: { start: 0, end: 0 },
  operations: 0
};

function monthLabel(key: string, locale: string, short = false) {
  return new Date(key + "-01T12:00:00").toLocaleDateString(locale === "en" ? "en-GB" : "ru-RU", {
    month: short ? "short" : "long"
  }).replace(".", "");
}

function MonthChart({ data, currency, link }: {
  data: YearRecap;
  currency: string;
  link: (month?: string, categoryId?: string) => string;
}) {
  const { t, locale } = useI18n();
  const [picked, setPicked] = useState("");
  const money = (value: number) => formatCurrency(value, currency);
  const selected = data.months.find(m => m.month === picked) ?? data.months.at(-1);
  if (!selected) return null;
  const max = Math.max(...data.months.flatMap(m => [m.income, m.expense]), 0.01);
  const calendar = Array.from({ length: 12 }, (_, i) => {
    const key = data.year + "-" + String(i + 1).padStart(2, "0");
    return { key, row: data.months.find(m => m.month === key) };
  });
  // Give short histories full-size tap targets instead of a run of empty columns.
  const sparse = data.months.length <= 6;
  const items = sparse ? calendar.filter(item => item.row) : calendar;
  const bar = (value: number, style: string) => (
    <span className={cn("rounded-t-sm transition-[height] duration-300", sparse ? "w-[28%] max-w-8" : "w-1.5 sm:w-2.5", style)}
      style={{ height: value > 0 ? Math.max(3, value / max * 100) + "%" : 0 }} />
  );
  return (
    <div className="min-w-0" data-testid="year-chart">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{t("annual.trend")}</h4>
        <div className="flex gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-success" />{t("rep.income")}</span>
          <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-primary" />{t("rep.expense")}</span>
        </div>
      </div>
      <div className={cn("relative mt-3 grid", !sparse && "annual-full")} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }} role="group" aria-label={t("annual.trend")}>
        <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 bottom-6 top-2 flex flex-col justify-between", !sparse && "max-sm:hidden")}>
          {[0, 1, 2].map(n => <span key={n} className="border-t border-dashed last:border-solid" />)}
        </div>
        {items.map(({ key, row }) => {
          const active = selected.month === key;
          const name = monthLabel(key, locale);
          const title = row ? t("annual.bar", { month: name, income: money(row.income), expense: money(row.expense) })
            : name + " · " + t("annual.noRows");
          return (
            <button type="button" key={key} title={title} aria-label={title} aria-pressed={active}
              onClick={() => setPicked(key)} disabled={!row}
              className={cn("annual-bar relative min-w-0 rounded-md pt-2 text-xs transition-colors enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary",
                active ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground")}>
              <span aria-hidden className="flex h-24 items-end justify-center gap-px sm:h-32 sm:gap-0.5">
                {row ? <>{bar(row.income, "bg-success")}{bar(row.expense, "bg-primary")}</>
                  : <span className="mb-1 size-1 rounded-full bg-muted-foreground/30" />}
              </span>
              <span aria-hidden className="block h-6 leading-6 capitalize sm:hidden">
                {items.length < 3 ? name : monthLabel(key, locale, true).slice(0, 3)}
              </span>
              <span aria-hidden className="hidden h-6 leading-6 capitalize sm:block">{items.length < 4 ? name : monthLabel(key, locale, true).slice(0, 3)}</span>
            </button>
          );
        })}
      </div>
      <Link href={link(selected.month)} data-testid="year-selected" className="mt-3 block rounded-xl bg-muted/60 px-3 py-2.5 transition-colors hover:bg-primary/10">
        <span className="flex items-center justify-between gap-2 font-semibold" aria-live="polite">
          <span className="capitalize">{monthLabel(selected.month, locale)}</span>
          <span className="num ml-auto">{selected.saved > 0 ? "+" : ""}{money(selected.saved)}</span>
          <ArrowRight className="size-4 shrink-0 text-primary" />
        </span>
        <span className="num mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1"><ArrowDownLeft className="size-4 text-success" /><span className="sr-only">{t("rep.income")}</span>{money(selected.income)}</span>
          <span className="inline-flex items-center gap-1"><ArrowUpRight className="size-4 text-primary" /><span className="sr-only">{t("rep.expense")}</span>{money(selected.expense)}</span>
        </span>
      </Link>
    </div>
  );
}

export function YearRecapCard({ currency, includeTransfers = false }: { currency: string; includeTransfers?: boolean }) {
  const { t, locale } = useI18n();
  const [year, setYear] = useState(thisYear);
  const { data, ready } = useApiPageData(EMPTY, `/year-recap?year=${year}&transfers=${includeTransfers ? 1 : 0}`);
  const money = (value: number) => formatCurrency(value, currency);
  const hidden = areAmountsHidden();
  const through = data.through ?? year + "-12-31";
  function link(month?: string, categoryId?: string) {
    const end = month ? month + "-" + new Date(year, Number(month.slice(5)), 0).getDate() : through;
    const params = new URLSearchParams({ from: month ? month + "-01" : year + "-01-01", to: end < through ? end : through });
    params.set(includeTransfers ? "includeTransfers" : "excludeTransfers", "1");
    if (categoryId) {
      params.set("type", "EXPENSE");
      params.set("categoryId", categoryId);
    } else params.set("excludeSales", "1");
    return "/transactions?" + params;
  }
  const highlights = [
    { label: t("annual.best"), item: data.best },
    { label: t("annual.worst"), item: data.worst }
  ];
  return (
    <Card id="year-recap" data-testid="year-recap" className="min-w-0 scroll-mt-20 overflow-hidden text-sm [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <div aria-live="polite">
          <h3 className="text-base font-semibold sm:text-lg">{t("annual.dateTitle", { year })}</h3>
          {ready && data.partial && <p className="text-xs text-muted-foreground">{t("annual.range", { date: formatDate(through) })}</p>}
        </div>
        <div className="no-print flex gap-1">
          <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t("yr.prev")}
            disabled={year <= 1000} onClick={() => setYear(year - 1)}><ChevronLeft /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t("yr.next")}
            disabled={year >= thisYear()} onClick={() => setYear(year + 1)}><ChevronRight /></Button>
        </div>
      </div>
      {!ready || !data.through || !data.operations ? (
        <p role="status" className="px-4 pb-6 pt-3 text-muted-foreground sm:px-6">
          {t(!ready ? "loading.generic" : !data.through ? "annual.failed" : "yr.empty")}
        </p>
      ) : (
        <div key={year} className="reveal space-y-5 px-4 pb-5 sm:px-6">
          <div className="annual-overview fa-hero relative isolate grid gap-4 overflow-hidden rounded-2xl p-4 text-white sm:grid-cols-[1.1fr_1.6fr] sm:items-center sm:p-5">
            <svg aria-hidden viewBox="0 0 360 160" preserveAspectRatio="none" className="pointer-events-none absolute inset-y-0 right-0 -z-10 h-full w-4/5 opacity-15" fill="none" stroke="currentColor">
              {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M0 ${165+i*7} C120 ${165-i*4} 260 ${40+i*18} 380 ${-40+i*10}`} />)}
            </svg>
            <div>
              <p className="text-sm text-white/90">{t(data.saved < 0 ? "annual.deficit" : data.saved === 0 ? "annual.flat" : "annual.left")}</p>
              <p className="num mt-1 text-[clamp(1.35rem,6vw,2rem)] font-semibold leading-tight" data-testid="year-saved">{money(data.saved)}</p>
              {data.savedRate !== null && data.saved > 0 && !hidden && <p className="mt-1 text-xs text-white/90">{t("yr.rate", { pct: data.savedRate })}</p>}
            </div>
            <dl className="grid grid-cols-2 gap-3 border-t border-white/25 pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
              {(["income", "expense"] as const).map(side => {
                const prior = data.previous?.[side];
                const pct = prior ? Math.round((data[side] - prior) / prior * 100) : null;
                return <div key={side}>
                  <dt className="flex items-center gap-1 text-xs text-white/90">
                    {side === "income" ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                    {t(side === "income" ? "rep.income" : "rep.expense")}
                  </dt>
                  <dd className="num mt-1 text-base font-semibold sm:text-xl">{money(data[side])}</dd>
                  {!hidden && pct !== null && <dd className="mt-1 text-xs text-white/90">
                    {t("yr.vsLast", { sign: pct > 0 ? "+" : pct < 0 ? "−" : "", pct: Math.abs(pct) })}
                  </dd>}
                </div>;
              })}
            </dl>
          </div>
          <div className="annual-detail grid gap-5 lg:grid-cols-[1.2fr_1fr] lg:gap-8">
            <div className="min-w-0">
              {!hidden && data.months.length === 1 && <p className="mb-1 text-xs text-muted-foreground">{t("annual.single")}</p>}
              {!hidden && <MonthChart data={data} currency={currency} link={link} />}
              <div className="mt-2">
                {highlights.map(({ label, item }) => data.months.length > 1 && item && (
                  <Link key={label} href={link(item.month)} className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 py-1 hover:text-primary">
                    <span><span className="block text-xs text-muted-foreground">{label}</span>
                      <span className="capitalize">{monthLabel(item.month, locale)}</span></span>
                    <span className="num font-medium">{money(item.saved)}</span>
                  </Link>
                ))}
              </div>
            </div>
            <div className="min-w-0">
              <h4 className="mb-1 font-semibold">{t("annual.category")}</h4>
              {!data.top.length && <p className="mt-4 text-muted-foreground">{t("rep.noExpenses")}</p>}
              {data.top.map(item => (
                <Link key={item.categoryId} href={link(undefined, item.categoryId)} data-testid="year-category"
                  className="group flex min-h-11 flex-col justify-center gap-1.5 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-[1_1_6rem] group-hover:text-primary">{item.category}</span>
                    {!hidden && <span className="num text-xs text-muted-foreground">{item.share}%</span>}
                    <span className="num max-w-[52%] text-right font-semibold">{money(item.amount)}</span>
                  </span>
                  {!hidden && <span className="h-1 overflow-hidden rounded-full bg-secondary">
                    <span className="grow-x block h-full rounded-full" style={{ backgroundColor: item.color || "hsl(var(--primary))", width: item.amount / data.expense * 100 + "%" }} />
                  </span>}
                </Link>
              ))}
              {data.biggest && <div className="mt-3 border-t pt-3">
                <p className="text-xs text-muted-foreground">{t("yr.biggest")} · {formatDate(data.biggest.date)}</p>
                <p className="mt-1 flex justify-between gap-2"><span className="line-clamp-2">{data.biggest.description}</span>
                  <span className="num max-w-[52%] shrink-0 font-semibold">{money(data.biggest.amount)}</span></p>
              </div>}
            </div>
          </div>
          <div role="group" aria-label={t("annual.cashTitle")} className="grid gap-4 border-t pt-4 sm:grid-cols-2">
            {([
              [t("annual.cash"), data.capital, Wallet],
              [t("annual.reserve"), data.cushion, Landmark]
            ] as const).map(([label, balance, Icon]) => {
              const delta = roundMoney(balance.end - balance.start);
              return <div key={label}>
                <p className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="size-4 shrink-0" />{label}</p>
                <div className="num mt-1 flex flex-wrap items-center gap-x-2">
                  <span>{money(balance.start)}</span><ArrowRight className="size-3 text-muted-foreground" />
                  <strong className="font-semibold">{money(balance.end)}</strong>
                  {!hidden && delta !== 0 && <span className={cn("text-xs", delta > 0 ? "text-success" : "text-destructive")}>
                    {delta > 0 ? "+" : ""}{money(delta)}
                  </span>}
                </div>
              </div>;
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-xs text-muted-foreground">{t("yr.operations", { count: data.operations })}</span>
            <Link href={link()} className="no-print inline-flex min-h-11 items-center gap-1 font-medium text-primary hover:underline">
              {t("annual.all")} <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      )}
    </Card>
  );
}
