"use client";

import { useMemo, useState } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ALL_OPTION,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { formatCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import {
  availableForecastFilter,
  EMPTY_FORECAST_FILTER,
  filterForecastEvents,
  forecastAccountKey,
  forecastFilterOptions
} from "@/lib/forecast-filter";
import type { ForecastEvent } from "@/types/finance";

// Planned forecast events with account/category drill-down (plan C2). The whole
// horizon is filterable so users can answer "what's driving the forecast for
// this account / category?".
export function ForecastEventsCard({
  events,
  currency
}: {
  events: ForecastEvent[];
  currency: string;
}) {
  const { t } = useI18n();
  const [selection, setFilter] = useState(EMPTY_FORECAST_FILTER);
  const options = useMemo(() => forecastFilterOptions(events), [events]);
  const { accounts, categories } = options;
  const filter = useMemo(() => availableForecastFilter(selection, options), [selection, options]);
  const filtered = useMemo(() => filterForecastEvents(events, filter), [events, filter]);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3">
        <CardTitle>{t("fc.events")}</CardTitle>
        <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          <Select
            value={filter.account || ALL_OPTION}
            onValueChange={(value) =>
              setFilter({ ...filter, account: value === ALL_OPTION ? "" : value })
            }
          >
            <SelectTrigger className="h-11 w-full min-w-0 sm:h-9 [&>span]:truncate" aria-label={t("fc.filterAccount")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_OPTION}>{t("tx.allAccounts")}</SelectItem>
              {accounts.map((account) => (
                <SelectItem key={account} value={account}>
                  {options.accountLabels.get(account)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={filter.category || ALL_OPTION}
            onValueChange={(value) =>
              setFilter({ ...filter, category: value === ALL_OPTION ? "" : value })
            }
          >
            <SelectTrigger className="h-11 w-full min-w-0 sm:h-9 [&>span]:truncate" aria-label={t("fc.filterCategory")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_OPTION}>{t("tx.allCategories")}</SelectItem>
              {categories.map((category) => (
                <SelectItem key={category} value={category}>
                  {category}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t(events.length ? "fc.noEvents" : "fc.empty")}</p>
        ) : (
          <div className="space-y-3">
            {filtered.map((event) => (
              <div
                key={event.id}
                className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere] sm:flex-row sm:items-start sm:justify-between sm:gap-3 rounded-lg border bg-muted/20 p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{event.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDate(event.date)} · {event.category} · {options.accountLabels.get(forecastAccountKey(event))}
                  </p>
                </div>
                <p
                  className={
                    event.type === "INCOME"
                      ? "min-w-0 max-w-full font-semibold tabular-nums sm:shrink-0 text-success"
                      : "min-w-0 max-w-full font-semibold tabular-nums sm:shrink-0 text-destructive"
                  }
                >
                  {event.type === "INCOME" ? "+" : "-"}
                  {formatCurrency(event.amount, currency)}
                </p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
