"use client";

import { CalendarDays, Search, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";

import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ALL_OPTION,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import type { TransactionsPageData } from "@/lib/data";
import type { CategoryOption } from "@/lib/data/demo-seed";
import { formatCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import {
  applyPeriodPreset,
  activeFilterCount,
  describeFilters,
  periodIsUnset,
  periodPresetOf,
  periodRange,
  withFilter,
  type ChipKind,
  type PeriodPresetId
} from "@/lib/transactions/filter-chips";
import { parseSort, type TxSort } from "@/lib/transactions/sort";
import { parseCategoryIds } from "@/lib/transactions/filter";
import { cn } from "@/lib/utils";

import { PeriodTools, Shortcuts, PreviewCount } from "./period-tools";
import { CategoryFilter, MoreFilters, useDebouncedParam } from "./filter-panels";

/**
 * The filters of the operations list: a title row and a grid of fields under it.
 *
 * Keep category and search visible. Dates, account and type expand together.
 * The screen opens on the current month rather than on the whole ledger: the
 * question people arrive with is what has happened this month. "За всё время"
 * is one click away and says so in the URL, which is how it is told apart from
 * a period nobody has chosen yet.
 *
 * Filtering itself still lives in the URL (see `lib/transactions/filter.ts`) —
 * this is only the remote control for it.
 */
export function TransactionFilterBar({
  categories,
  accounts,
  defaultLimit,
  currency,
  mobileSort,
  title
}: {
  categories: CategoryOption[];
  accounts: TransactionsPageData["accounts"];
  currency?: string;
  defaultLimit: number;
  /** The heading of the filters card — the gear and "clear" share its row. */
  title?: ReactNode;
  mobileSort?: (selected: string, change: (value: TxSort) => void) => ReactNode;
}) {
  const { t } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const router = useRouter();
  const url = useSearchParams();
  const [draft, setDraft] = useState<string | null>(null);
  const toolsOpen = Boolean(mobileSort) && draft !== null;
  const paramsString = toolsOpen ? draft! : url.toString();
  const searchParams = new URLSearchParams(paramsString);

  const go = useCallback(
    (next: URLSearchParams | string) => {
      const query = typeof next === "string" ? next : next.toString();
      if (toolsOpen) {
        setDraft(query);
        return;
      }
      router.push(query ? `/transactions?${query}` : "/transactions");
    },
    [router, toolsOpen]
  );
  const setParam = useCallback(
    (key: string, value: string) => go(withFilter(new URLSearchParams(paramsString), key, value)),
    [go, paramsString]
  );

  const [expanded, setExpanded] = useState(false);
  const debtId = searchParams.get("liabilityId");
  const [query, setQuery] = useDebouncedParam(searchParams.get("q") ?? "", "q", setParam);

  // Arriving with nothing said about a period means the current month — written
  // into the URL rather than assumed, so the dates in the fields, the chips, the
  // list and any link copied out of here all agree on what is being shown.
  useEffect(() => {
    if (toolsOpen || !periodIsUnset(new URLSearchParams(paramsString))) return;
    const month = periodRange("thisMonth");
    if (!month) return;
    const next = new URLSearchParams(paramsString);
    next.set("from", month.from);
    next.set("to", month.to);
    router.replace(`/transactions?${next.toString()}`);
  }, [paramsString, router, toolsOpen]);

  const preset = periodPresetOf(searchParams);
  const chips = describeFilters(searchParams, {
    categories,
    accounts: accounts.map((account) => ({ id: account.id, label: account.name })),
    label: (kind, value) => chipLabel(t, kind, value, preset, currency)
  });
  const count = activeFilterCount(searchParams);

  const monthOnly = preset === "thisMonth" && chips.length === 1 && count <= 1;
  const selectedCategories = parseCategoryIds(searchParams.get("categoryId"));
  const type = searchParams.get("type") ?? "ALL";
  const accountId = searchParams.get("accountId") || ALL_OPTION;

  const controls = (
    <>
      <div className="ledger-options max-md:order-2 flex min-h-9 min-w-0 flex-col gap-2 md:flex-row md:items-center">
        {title ? <div className="sr-only">{title}</div> : null}

        {!mobileSort && (
          <button
            type="button"
            aria-label={t("ux.period")}
            title={t("ux.period")}
            aria-expanded={expanded}
            data-testid="tx-period-toggle"
            onClick={() => setExpanded(!expanded)}
            className={cn(
              "inline-flex h-11 min-w-11 md:h-9 md:min-w-9 shrink-0 items-center justify-center gap-2 rounded-md border px-2 text-sm",
              expanded && "border-primary bg-primary/10 text-primary"
            )}
          >
            <CalendarDays className="size-4" />
            <span className="hidden min-[360px]:inline md:hidden xl:inline">{t("tx.period")}</span>
          </button>
        )}
        <MoreFilters
          draft={toolsOpen}
          defaultLimit={defaultLimit}
          paramsString={paramsString}
          count={count}
          onGo={go}
          onSetParam={setParam}
        />

        {toolsOpen && <span className="text-sm font-medium">{t("common.category")}</span>}
        <CategoryFilter
          className="min-w-0 md:flex-1"
          categories={categories}
          selected={selectedCategories}
          onChange={(ids) => setParam("categoryId", ids.join(","))}
        />
      </div>

      {/* Поля — сеткой, а не строкой с переносом. В строке каждое поле было
          шириной своего текста, ряды кончались где придётся, и правый край
          выходил рваным. В сетке каждый ряд — во всю ширину карточки:
          на телефоне даты — две равные колонки с тире между ними, счёт и тип —
          две равные колонки; на широком экране всё это встаёт в один ряд.
          Колонки — minmax(0, …): иначе поле упёрлось бы в ширину своего
          текста и вылезло за край (сторож — e2e/responsive). */}
      <div
        className={cn(
          "ledger-range order-2 col-span-full grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]",
          expanded || mobileSort ? "grid" : "hidden",
          toolsOpen && "order-none"
        )}
      >
        {/* The period as the two dates it actually is. A named period fills
            both in (the gear holds the names); typing over one of them keeps
            the other. Пара не разрывается никогда: она — одна клетка сетки со
            своими тремя колонками, и поля в ней всегда равной ширины. */}
        <div className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 lg:col-span-1">
          <Input
            type="date"
            aria-label={t("tx.from")}
            value={searchParams.get("from") ?? ""}
            max={searchParams.get("to") || undefined}
            onChange={(event) => setParam("from", event.target.value)}
            className="h-11 min-w-0 px-1 text-xs sm:h-9 sm:px-2 sm:text-sm"
          />
          <span className="text-muted-foreground" aria-hidden>
            —
          </span>
          <Input
            type="date"
            aria-label={t("tx.to")}
            value={searchParams.get("to") ?? ""}
            min={searchParams.get("from") || undefined}
            onChange={(event) => setParam("to", event.target.value)}
            className="h-11 min-w-0 px-1 text-xs sm:h-9 sm:px-2 sm:text-sm"
          />
        </div>

        {toolsOpen && (
          <div className="col-span-2 grid grid-cols-2 gap-2 text-sm font-medium">
            <span>{t("tx.account")}</span>
            <span>{t("tx.type")}</span>
          </div>
        )}
        <Select
          value={accountId}
          onValueChange={(value) => setParam("accountId", value === ALL_OPTION ? "" : value)}
        >
          <SelectTrigger className="h-9 w-full min-w-0" aria-label={t("tx.account")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_OPTION}>{t("tx.allAccounts")}</SelectItem>
            {accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {account.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={type}
          onValueChange={(value) => setParam("type", value === "ALL" ? "" : value)}
        >
          <SelectTrigger className="h-9 w-full min-w-0" aria-label={t("tx.type")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t("tx.type.all")}</SelectItem>
            <SelectItem value="EXPENSE">{t("tx.type.expense")}</SelectItem>
            <SelectItem value="INCOME">{t("tx.type.income")}</SelectItem>
            {/* Both halves of a transfer are ordinary rows; this picks out the
                pair rather than a type of its own. */}
            <SelectItem value="TRANSFER">{t("tx.type.transfer")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!mobileSort && (chips.length > 0 || count > 0) ? (
        // Крестик чипа на телефоне — 44 px (tap-target), и чип раздувался в
        // таблетку той же высоты. Отрицательные поля по вертикали оставляют
        // зону нажатия прежней, а сам чип — в строку текста.
        <div
          data-testid="filter-chips"
          className="order-4 col-span-full flex flex-wrap items-center gap-1.5 py-0.5"
        >
          {/* «Сбросить» — первым в ряду выбранного, рядом с тем, что он
              снимает, и только когда снимать есть что. В первом ряду ему нет
              места: там заголовок, кнопка фильтров и категории. Сброс
              возвращает к текущему месяцу — к тому, с чем экран открывается. */}
          {count > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground"
              onClick={() => go("")}
            >
              <X className="size-3.5" />
              {t("tx.filters.clearAll")}
            </Button>
          ) : null}
          {(
            [
              ["excludeTransfers", t("ux.skipTransfers")],
              ["includeTransfers", t("rev.withTransfers")],
              ["excludeSales", t("rev.noSales")]
            ] as const
          ).map(([key, label]) =>
            searchParams.get(key) === "1" ? (
              <button
                key={key}
                className="min-h-8 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary"
                type="button"
                onClick={() => setParam(key, "")}
              >
                {label} ×
              </button>
            ) : null
          )}
          {debtId ? (
            <button
              className="min-h-8 w-fit rounded-full bg-primary/10 px-3 py-1 text-sm text-primary"
              type="button"
              onClick={() => setParam("liabilityId", "")}
            >
              {t("ux.history")} ×
            </button>
          ) : null}
          {chips.map((chip) => (
            <span
              key={chip.id}
              className="inline-flex max-w-full items-center gap-1 rounded-full border bg-card [overflow-wrap:anywhere] py-1 pl-2.5 pr-1.5 text-xs"
            >
              {chip.label}
              <button
                type="button"
                aria-label={`${t("tx.filters.clearOne")}: ${chip.label}`}
                onClick={() => go(chip.next)}
                className="tap-target -my-2.5 inline-flex items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-destructive"
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {/* Resetting everything used to live here too, at the end of a list
              that wraps onto its own lines — the last place the eye lands. It
              is on the bar itself now, beside the controls that set the
              filters; each chip keeps its own ✕ for dropping just one. */}
        </div>
      ) : null}
    </>
  );

  return (
    <div
      data-open={toolsOpen}
      data-month={monthOnly}
      className="ledger-tools grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]"
    >
      {!mobileSort && controls}
      {mobileSort && (
        <PeriodTools
          params={new URLSearchParams(url.toString())}
          go={go}
          show={() => setDraft(url.toString())}
          search={() => {
            setSearchOpen(true);
            requestAnimationFrame(() => document.getElementById("tx-search")?.focus());
          }}
          count={monthOnly ? 0 : chips.filter((c) => c.id !== "period" && c.id !== "type").length}
          label={chips.find((c) => c.id === "period")?.label ?? t("tx.period." + preset)}
        />
      )}
      <div className={cn("min-w-0 gap-1.5", mobileSort ? "grid" : "ledger-search flex")}>
        {mobileSort && (
          <Dialog open={toolsOpen} onOpenChange={(open) => setDraft(open ? url.toString() : null)}>
            <DialogContent
              data-testid="mobile-filters"
              aria-describedby={undefined}
              className="tx-sheet min-w-0 self-end grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-2 p-4"
            >
              <div className="flex min-h-10 items-center justify-between pr-9">
                <DialogTitle>{t("tx.filters")}</DialogTitle>
                <button
                  type="button"
                  onClick={() => go(applyPeriodPreset(new URLSearchParams(), "thisMonth"))}
                  className="min-h-10 px-2 text-sm font-medium text-primary"
                >
                  {t("tx.quickReset")}
                </button>
              </div>
              <div
                data-filter-scroll=""
                className="grid auto-rows-max min-h-0 min-w-0 content-start gap-3 overflow-y-auto overscroll-contain px-1 py-1"
              >
                <Shortcuts params={searchParams} go={go} />
                {controls}
                <div className="order-3 grid gap-1 text-sm">
                  <span>{t("tx.sort.label")}</span>
                  {mobileSort(parseSort(searchParams.get("sort")), (value) =>
                    setParam("sort", value === "date-desc" ? "" : value)
                  )}
                </div>
              </div>
              <DialogClose asChild>
                <Button
                  className="h-12"
                  onClick={() => {
                    if (paramsString !== url.toString())
                      router.push(paramsString ? `/transactions?${paramsString}` : "/transactions");
                  }}
                >
                  <PreviewCount query={paramsString} />
                </Button>
              </DialogClose>
            </DialogContent>
          </Dialog>
        )}
        {mobileSort && !toolsOpen && (
          <div
            className="flex flex-wrap items-center gap-1 empty:hidden"
            data-testid="mobile-active-filters"
          >
            {chips
              .filter((c) => !["type", "period", "q"].includes(c.id))
              .map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => go(c.next)}
                  className="max-w-full truncate rounded-full bg-primary/10 px-3 py-1.5 text-xs text-primary"
                >
                  {c.label} ×
                </button>
              ))}
          </div>
        )}
        <div
          className={cn(
            "ledger-query relative min-w-0 flex-1",
            mobileSort && !searchOpen && !query && "hidden"
          )}
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="tx-search"
            aria-label={t("tx.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("tx.search.placeholder")}
            className="h-11 md:h-9 pl-9 pr-10 md:pr-3"
          />
          {mobileSort && (query || searchOpen) && (
            <button
              type="button"
              className="absolute right-0 top-0 grid size-11 place-items-center"
              aria-label={t("tx.quickReset")}
              onClick={() => {
                setSearchOpen(false);
                setQuery("");
                setParam("q", "");
              }}
            >
              <X className="size-4" />
            </button>
          )}
          {!query ? (
            <span
              aria-hidden
              className="ledger-placeholder pointer-events-none absolute left-9 top-1/2 hidden -translate-y-1/2 text-sm text-muted-foreground"
            >
              {t("tx.search")}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function chipLabel(
  t: (key: string, vars?: Record<string, string | number>) => string,
  kind: ChipKind,
  value: string,
  preset: PeriodPresetId,
  currency?: string
): string {
  switch (kind) {
    case "q":
      return t("tx.chip.q", { value });
    case "period": {
      if (preset !== "custom") return t(`tx.period.${preset}`);
      const [from, to] = value.split("→");
      if (from && to) return t("tx.chip.range", { from: formatDate(from), to: formatDate(to) });
      if (from) return t("tx.chip.from", { from: formatDate(from) });
      return t("tx.chip.to", { to: formatDate(to) });
    }
    case "type":
      if (value === "INCOME") return t("tx.type.income");
      return value === "TRANSFER" ? t("tx.type.transfer") : t("tx.type.expense");
    case "minAmount":
      return t("tx.chip.min", { amount: formatCurrency(Number(value), currency) });
    case "maxAmount":
      return t("tx.chip.max", { amount: formatCurrency(Number(value), currency) });
    case "tag":
      return t("tx.chip.tag", { value });
    default:
      return value;
  }
}
