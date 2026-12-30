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
  const used = new Set([...names].filter(([, count]) => count === 1).map(([name]) => name));
  const ordinals = new Map<string, number>();
  for (const key of [...rows.keys()].sort()) {
    const row = rows.get(key)!;
    if (names.get(row.account) === 1) {
      accountLabels.set(key, row.account);
      continue;
    }
    const label = row.accountCurrency ? row.account + " · " + row.accountCurrency : row.account;
    let ordinal = (ordinals.get(label) ?? 0) + 1;
    let candidate = ordinal > 1 ? label + " · " + ordinal : label;
    while (used.has(candidate)) candidate = label + " · " + ++ordinal;
    ordinals.set(label, ordinal);
    used.add(candidate);
    accountLabels.set(key, candidate);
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
