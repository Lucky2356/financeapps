"use client";

import { useMediaQuery } from "@/hooks/use-media-query";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { TransactionFilterBar } from "@/components/transactions/filter-bar";
import { CardHeader, CardTitle } from "@/components/ui/card";
import { NOTICE_ACTION_CLASS, NoticeLine } from "@/components/ui/notice-line";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import type { TransactionsPageData } from "@/lib/data";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { TX_SORTS, type TxSort } from "@/lib/transactions/sort";

/** Шапка карточки списка: фильтры, итоги под фильтром, порядок, будущие даты. */
export function TransactionListHeader({
  pageData,
  visibleCount,
  totals,
  net,
  sort,
  sortLabel,
  onSortChange
}: {
  pageData: TransactionsPageData;
  visibleCount: number;
  totals: { income: number; expense: number };
  net: number;
  sort: TxSort;
  sortLabel: Record<TxSort, string>;
  onSortChange: (next: TxSort) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const router = useRouter();
  const { t } = useI18n();

  const mobile = useMediaQuery("(max-width: 767px)");
  const sorting = (selected: string, change: (value: TxSort) => void) => (
    <Select value={selected} onValueChange={(value) => change(value as TxSort)}>
      <SelectTrigger
        className="h-11 w-full px-3 text-sm md:h-9 md:w-48"
        aria-label={t("tx.sort.label")}
        data-testid="tx-sort"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TX_SORTS.map((value) => (
          <SelectItem key={value} value={value}>
            {sortLabel[value]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  return (
    <CardHeader className="ledger-head gap-0.5 space-y-0 max-sm:p-2 max-sm:pb-0 sm:gap-2 sm:py-3">
      {/* Every way of adding something — an operation, a transfer, a split
          receipt — is the round "+" button. What stands here instead are
          the filters that decide which rows are below. */}
      <div data-testid="tx-filters" className="scroll-mt-20">
        <TransactionFilterBar
          mobileSort={mobile ? sorting : undefined}
          title={<CardTitle>{t("tx.title")}</CardTitle>}
          categories={pageData.categories}
          accounts={pageData.accounts}
          currency={pageData.currency}
          defaultLimit={pageData.pagination.limit}
        />
      </div>

      {/* The totals belong to the rows below them: they follow the filter,
          unlike the month tiles at the top of the screen.
          Порядок — во всю ширину на телефоне: справа от итогов ему оставалась
          полоска, и итоги ломались в четыре строки; с sm он встаёт справа. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-sm font-medium text-primary sm:hidden"
        >
          {t("ux.totals")} ({visibleCount}){" "}
          {!expanded && (
            <span className={`num ml-auto min-w-0 text-right [overflow-wrap:anywhere] ${net >= 0 ? "text-success" : "text-destructive"}`}>
              {net > 0 ? "+" : ""}{formatCurrency(net, pageData.currency)}
            </span>
          )}
          <ChevronDown aria-hidden className={expanded ? "size-4 rotate-180" : "size-4"} />
        </button>
        <p
          className={`num min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm max-sm:order-last max-sm:w-full sm:flex ${expanded ? "flex" : "hidden"}`}
        >
          <span className="text-muted-foreground">{t("tx.shown", { count: visibleCount })}</span>
          <span className="text-success">+{formatCurrency(totals.income, pageData.currency)}</span>
          <span className="text-destructive">
            -{formatCurrency(totals.expense, pageData.currency)}
          </span>
          <span
            className={net >= 0 ? "font-semibold text-success" : "font-semibold text-destructive"}
          >
            {t("tx.sumNet")}: {formatCurrency(net, pageData.currency)}
          </span>
        </p>
        {!mobile && sorting(sort, onSortChange)}
      </div>

      {/* Money that has already left the balance for a day that has not
          arrived. Counted over the whole ledger rather than the rows below:
          the screen opens on the current month, so an operation dated a
          year out is not on the page at all — while the home screen has
          already subtracted it. Deliberate post-dating is a real thing, so
          this states the fact and offers the rows; it does not scold. */}
      {pageData.futureDated.count > 0 ? (
        <NoticeLine testId="future-dated-notice">
          <span>
            {t("tx.future.notice", {
              count: pageData.futureDated.count,
              sum: formatCurrency(Math.abs(pageData.futureDated.net), pageData.currency)
            })}
          </span>
          <button
            type="button"
            className={NOTICE_ACTION_CLASS}
            onClick={() => {
              const from = new Date();
              from.setDate(from.getDate() + 1);
              const iso = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-${String(from.getDate()).padStart(2, "0")}`;
              router.push(`/transactions?from=${iso}&to=2999-12-31`);
            }}
          >
            {t("tx.future.show")}
          </button>
        </NoticeLine>
      ) : null}
    </CardHeader>
  );
}
