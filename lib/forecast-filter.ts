import type { ForecastEvent } from "@/types/finance";

export type ForecastEventFilter = {
  account: string;
  category: string;
};

export const EMPTY_FORECAST_FILTER: ForecastEventFilter = { account: "", category: "" };

// Older snapshots only have names. New events use stable IDs even after a rename.
export function forecastAccountKey(event: ForecastEvent) {
  return event.accountId ? `id:${event.accountId}` : event.account;
}

export function forecastFilterOptions(events: ForecastEvent[]) {
  const rows = new Map(events.map(event => [forecastAccountKey(event), event]));
  const names = new Map<string, number>();
  for (const row of rows.values()) names.set(row.account, (names.get(row.account) ?? 0) + 1);
  const accountLabels = new Map<string, string>();
  const ordinals = new Map<string, number>();
  for (const key of [...rows.keys()].sort()) {
    const row = rows.get(key)!;
    let label = row.account;
    if ((names.get(label) ?? 0) > 1 && row.accountCurrency) label += " · " + row.accountCurrency;
    const ordinal = (ordinals.get(label) ?? 0) + 1;
    ordinals.set(label, ordinal);
    accountLabels.set(key, ordinal > 1 ? label + " · " + ordinal : label);
  }
  const accounts = [...rows.keys()].sort((a, b) =>
    accountLabels.get(a)!.localeCompare(accountLabels.get(b)!, "ru")
  );
  const categories = [...new Set(events.map((event) => event.category))].sort((a, b) =>
    a.localeCompare(b, "ru")
  );
  return { accounts, categories, accountLabels };
}

// Applies the account/category filter; an empty string means "all".
export function filterForecastEvents(
  events: ForecastEvent[],
  filter: ForecastEventFilter
): ForecastEvent[] {
  return events.filter(
    (event) =>
      (!filter.account || forecastAccountKey(event) === filter.account) &&
      (!filter.category || event.category === filter.category)
  );
}

export function availableForecastFilter(
  filter: ForecastEventFilter,
  options: ReturnType<typeof forecastFilterOptions>
): ForecastEventFilter {
  return {
    account: options.accounts.includes(filter.account) ? filter.account : "",
    category: options.categories.includes(filter.category) ? filter.category : ""
  };
}
