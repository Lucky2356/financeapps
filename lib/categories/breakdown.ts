import { DEFAULT_CATEGORY_COLOR } from "@/lib/categories/palette";
import { addBooked, roundMoney } from "@/lib/utils";

// Splitting a month's money by category — the shape both pie charts are drawn
// from. Expenses already had one (built from the budget rows); income did not,
// which is why the dashboard could show where money went but never where it
// came from.

export type CategorySlice = {
  /** Which category this slice is — the ring is clickable, and a label is not an id. */
  categoryId: string;
  name: string;
  value: number;
  fill: string;
};

type Row = {
  type: string;
  amount: number;
  date: string;
  category: { id: string; label: string };
};

/**
 * Totals one month of one kind of operation per category, largest first.
 *
 * Categories with nothing in them are left out rather than drawn as zero-width
 * slices, and a category whose colour is missing falls back to the neutral one
 * so a slice is never invisible.
 */
export function categoryBreakdown(
  rows: Row[],
  options: {
    type: "INCOME" | "EXPENSE";
    /** Month prefix, "YYYY-MM". Omit to count every row given. */
    month?: string;
    colorOf: (categoryId: string) => string | undefined;
  }
): CategorySlice[] {
  const totals = new Map<string, CategorySlice>();

  for (const row of rows) {
    if (row.type !== options.type) continue;
    if (options.month && !row.date.startsWith(options.month)) continue;
    if (!(row.amount > 0)) continue;

    const key = row.category.id;
    const existing = totals.get(key);
    if (existing) existing.value = addBooked(existing.value, row.amount);
    else {
      totals.set(key, {
        categoryId: key,
        name: row.category.label,
        value: row.amount,
        fill: options.colorOf(key) || DEFAULT_CATEGORY_COLOR
      });
    }
  }

  return [...totals.values()]
    .map((slice) => ({ ...slice, value: roundMoney(slice.value) }))
    .sort((a, b) => b.value - a.value);
}

export type RankedCategory = {
  categoryId: string;
  category: string;
  color: string;
  total: number;
  /** Percentage of the period's total for this kind, one decimal. */
  share: number;
};

/**
 * The analytics view's ranking: same totals, plus each category's share of the
 * period and a cap on how many are listed. Rows are filtered from `since`
 * onwards (an ISO date prefix, compared as text like the rest of the storage
 * layer does).
 */
export function topCategories(
  rows: Row[],
  options: {
    type: "INCOME" | "EXPENSE";
    since: string;
    /**
     * Exclusive upper end of the window. Without one the ranking counted rows
     * dated beyond the period it claims to cover — a future-dated operation
     * took a share of a six-month total it does not belong to.
     */
    until?: string;
    colorOf: (categoryId: string) => string | undefined;
    /** How many to list. Omitted (or 0) means every category with money in it. */
    limit?: number;
  }
): RankedCategory[] {
  const matching = rows.filter(
    (row) =>
      row.type === options.type &&
      row.date >= options.since &&
      (!options.until || row.date < options.until) &&
      row.amount > 0
  );
  const total = matching.reduce((sum, row) => addBooked(sum, row.amount), 0);

  const totals = new Map<string, RankedCategory>();
  for (const row of matching) {
    const existing = totals.get(row.category.id);
    if (existing) existing.total = addBooked(existing.total, row.amount);
    else {
      totals.set(row.category.id, {
        categoryId: row.category.id,
        category: row.category.label,
        color: options.colorOf(row.category.id) || DEFAULT_CATEGORY_COLOR,
        total: row.amount,
        share: 0
      });
    }
  }

  return [...totals.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, options.limit && options.limit > 0 ? options.limit : totals.size)
    .map((item) => ({
      ...item,
      total: roundMoney(item.total),
      share: total > 0 ? Math.round((item.total / total) * 1000) / 10 : 0
    }));
}

/** Keep the total represented in the legend even for very small categories.
 * Compute the remainder's share before rounding, not from rounded percentages. */
export function categoryLegend(slices: RankedCategory[], otherLabel: string): RankedCategory[] {
  if (slices.length <= 6) return slices;
  const total = slices.reduce((sum, item) => sum + item.total, 0);
  const rest = roundMoney(slices.slice(6).reduce((sum, item) => sum + item.total, 0));
  return [
    ...slices.slice(0, 6),
    {
      categoryId: "__rest__",
      category: otherLabel,
      color: "hsl(var(--muted-foreground))",
      total: rest,
      share: total > 0 ? Math.round((rest / total) * 1000) / 10 : 0
    }
  ];
}
