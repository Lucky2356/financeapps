"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, SlidersHorizontal, Search } from "lucide-react";
import { addMonths, format, subDays } from "date-fns";
import { useDataVersion } from "@/hooks/use-data-version";
import { apiClient } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n/context";
import { applyPeriodPreset, periodRange } from "@/lib/transactions/filter-chips";
import { cn } from "@/lib/utils";

type Props = { params: URLSearchParams; go: (p: URLSearchParams) => void };
export function PeriodTools({
  params,
  go,
  show,
  search,
  label,
  count
}: Props & { show: () => void; search: () => void; label: string; count: number }) {
  const { t, locale } = useI18n();
  const from = params.get("from") || "";
  const anchor = new Date(from + "T12:00:00");
  const valid = Number.isFinite(anchor.getTime());
  const range = periodRange("thisMonth", valid ? anchor : new Date());
  const whole = range && from === range.from && params.get("to") === range.to;
  const month = whole ? anchor : new Date();
  const title = whole
    ? new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ru-RU", {
        month: "long",
        year: "numeric"
      })
        .format(month)
        .replace(/ г\.$/, "")
    : label;
  const shift = (n: number) => go(applyPeriodPreset(params, "thisMonth", addMonths(month, n)));
  const type = params.get("type") || "";
  const cls =
    "flex min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-muted active:scale-95";
  return (
    <div className="min-w-0 space-y-1">
      <div className="ledger-month flex items-center gap-1">
        <button className={cls} type="button" onClick={() => shift(-1)} aria-label={t("tx.prev")}>
          <ChevronLeft className="size-5" />
        </button>
        <button
          type="button"
          onClick={show}
          className="min-h-11 min-w-0 flex-1 text-sm leading-tight [overflow-wrap:anywhere] font-semibold first-letter:uppercase"
        >
          {title}
        </button>
        <button className={cls} type="button" onClick={() => shift(1)} aria-label={t("tx.next")}>
          <ChevronRight className="size-5" />
        </button>
        <button type="button" className={cls} onClick={search} aria-label={t("tx.search")}>
          <Search className="size-5" />
        </button>
        <button
          className={cn(cls, "ledger-toggle relative bg-primary/10 text-primary")}
          type="button"
          onClick={show}
          aria-label={t("ux.tools")}
        >
          <SlidersHorizontal className="size-5" />
          {count > 0 && (
            <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
              {count}
            </span>
          )}
        </button>
      </div>
      <div role="group" aria-label={t("tx.type")} className="flex flex-wrap gap-1">
        {["", "EXPENSE", "INCOME", "TRANSFER"].map((id, i) => (
          <button
            type="button"
            key={id}
            aria-pressed={type === id}
            className={cn(
              "min-h-10 flex-auto rounded-xl px-1 text-xs font-medium transition-colors",
              type === id
                ? "bg-primary text-primary-foreground"
                : "bg-muted/50 text-muted-foreground hover:bg-muted"
            )}
            onClick={() => {
              const next = new URLSearchParams(params);
              next.delete("page");
              next.delete("type");
              next.delete("excludeTransfers");
              next.delete("includeTransfers");
              if (id) next.set("type", id);
              go(next);
            }}
          >
            {t(["tx.allTypes", "tx.expensesQuick", "tx.incomesQuick", "tx.transfersQuick"][i])}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Shortcuts({ params, go }: Props) {
  const { t } = useI18n();
  const today = new Date();
  const options = [
    ["tx.quickToday", 0],
    ["tx.quickWeek", 6],
    ["tx.quickMonth", -1],
    ["tx.period.all", -2]
  ] as const;
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{t("tx.period")}</span>
      <div className="flex flex-wrap gap-1">
        {options.map(([name, days]) => {
          const next = applyPeriodPreset(params, days === -2 ? "all" : "thisMonth", today);
          if (days >= 0) {
            next.set("from", format(subDays(today, days), "yyyy-MM-dd"));
            next.set("to", format(today, "yyyy-MM-dd"));
          }
          const active = ["from", "to", "period"].every((k) => next.get(k) === params.get(k));
          return (
            <button
              type="button"
              key={name}
              onClick={() => go(next)}
              aria-pressed={active}
              className={cn(
                "min-h-10 flex-auto rounded-lg px-1 text-xs font-medium",
                active ? "bg-primary/15 text-primary" : "bg-muted/60"
              )}
            >
              {t(name)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PreviewCount({ query }: { query: string }) {
  const { t } = useI18n();
  const revision = useDataVersion();
  const [preview, setPreview] = useState<{ query: string; revision: number; n?: number } | null>(
    null
  );
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams(query);
      params.set("limit", "1");
      params.delete("page");
      void apiClient
        .get(`/transactions?${params}`)
        .then((page) => {
          if (live) setPreview({ query, revision, n: page.pagination.total });
        })
        .catch(() => {
          if (live) setPreview({ query, revision });
        });
    }, 160);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, revision]);
  return (
    <span aria-live="polite">
      {preview?.query !== query || preview.revision !== revision
        ? t("loading.generic")
        : preview.n === undefined
          ? t("recon.done")
          : t("tx.preview", { n: preview.n })}
    </span>
  );
}
