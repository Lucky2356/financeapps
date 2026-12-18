"use client";

import { CalendarDays, Search, SlidersHorizontal, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";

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
  activeFilterCount,
  describeFilters,
  periodIsUnset,
  periodPresetOf,
  periodRange,
  withFilter,
  type ChipKind,
  type PeriodPresetId
} from "@/lib/transactions/filter-chips";
import { parseCategoryIds } from "@/lib/transactions/filter";
import { cn } from "@/lib/utils";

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
  title
}: {
  categories: CategoryOption[];
  accounts: TransactionsPageData["accounts"];
  currency?: string;
  defaultLimit: number;
  /** The heading of the filters card — the gear and "clear" share its row. */
  title?: ReactNode;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramsString = searchParams.toString();

  const go = useCallback(
    (next: URLSearchParams | string) => {
      const query = typeof next === "string" ? next : next.toString();
      router.push(query ? `/transactions?${query}` : "/transactions");
    },
    [router]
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
    if (!periodIsUnset(new URLSearchParams(paramsString))) return;
    const month = periodRange("thisMonth");
    if (!month) return;
    const next = new URLSearchParams(paramsString);
    next.set("from", month.from);
    next.set("to", month.to);
    router.replace(`/transactions?${next.toString()}`);
  }, [paramsString, router]);

  const preset = periodPresetOf(searchParams);
  const chips = describeFilters(searchParams, {
    categories,
    accounts: accounts.map((account) => ({ id: account.id, label: account.name })),
    label: (kind, value) => chipLabel(t, kind, value, preset, currency)
  });
  const count = activeFilterCount(searchParams);
  const [toolsOpen, setToolsOpen] = useState(false);
  const monthOnly = preset === "thisMonth" && chips.length === 1 && count <= 1;
  const selectedCategories = parseCategoryIds(searchParams.get("categoryId"));
  const type = searchParams.get("type") ?? "ALL";
  const accountId = searchParams.get("accountId") || ALL_OPTION;

  return (
    <div
      data-open={toolsOpen}
      data-month={monthOnly}
      className="ledger-tools grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]"
    >
      <div className="ledger-options flex min-h-9 min-w-0 items-center gap-2">
        {title ? <div className="sr-only">{title}</div> : null}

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
        <MoreFilters
          defaultLimit={defaultLimit}
          paramsString={paramsString}
          count={count}
          onGo={go}
          onSetParam={setParam}
        />

        <CategoryFilter
          className="min-w-0 flex-1"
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
          expanded ? "grid" : "hidden"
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

      <div className="ledger-search flex min-w-0 gap-1.5">
        {!toolsOpen && (
          <button
            type="button"
            aria-label={t("ux.period")}
            aria-expanded={expanded}
            className={cn(
              "flex h-11 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs md:hidden",
              expanded && "border-primary bg-primary/10 text-primary"
            )}
            onClick={() => setExpanded(!expanded)}
          >
            <CalendarDays aria-hidden className="size-4" />
            <span className="hidden min-[380px]:inline">
              {preset === "thisMonth" ? t("tx.period.thisMonth") : t("tx.period")}
            </span>
          </button>
        )}
        <button
          type="button"
          className="ledger-toggle hidden min-h-11 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium text-primary"
          aria-label={t("ux.tools")}
          aria-expanded={toolsOpen}
          onClick={() => {
            setToolsOpen(!toolsOpen);
            setExpanded(!toolsOpen);
          }}
        >
          <SlidersHorizontal className="size-4" />
          {t("tx.filters")}
          {!monthOnly && count > 0 && <span className="num font-semibold">{count}</span>}
        </button>
        <div className="ledger-query relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="tx-search"
            aria-label={t("tx.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("tx.search.placeholder")}
            className="h-11 md:h-9 pl-9 pr-1 md:pr-3"
          />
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

      {chips.length > 0 || count > 0 ? (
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
              className="inline-flex items-center gap-1 rounded-full border bg-card py-1 pl-2.5 pr-1.5 text-xs"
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
