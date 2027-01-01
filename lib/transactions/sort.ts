// Порядок строк в «Учёте»: новые сверху (как всегда), старые сверху, крупные
// сверху, мелкие сверху. Раньше порядка выбрать было нельзя — «найти самую
// большую трату месяца» значило выгружать таблицу.

export const TX_SORTS = ["date-desc", "date-asc", "amount-desc", "amount-asc"] as const;
export type TxSort = (typeof TX_SORTS)[number];

export function parseSort(raw: string | null | undefined): TxSort {
  return (TX_SORTS as readonly string[]).includes(raw ?? "") ? (raw as TxSort) : "date-desc";
}

/** Порядок по дате — только он делит список на дни. */
export const isDateSort = (sort: TxSort) => sort === "date-desc" || sort === "date-asc";

type Sortable = { date: string; createdAt?: string; amount: number };

type Ranked<T> = { row: T; time: number; amount: number };

/** Stable ties are resolved by input order, including across page boundaries. */
function compare<T extends Sortable>(sort: TxSort, a: Ranked<T>, b: Ranked<T>) {
  if (sort === "amount-asc" && a.amount !== b.amount) return a.amount - b.amount;
  if (sort === "amount-desc" && a.amount !== b.amount) return b.amount - a.amount;
  const left = a.row.createdAt ?? "";
  const right = b.row.createdAt ?? "";
  const newest = b.time - a.time || (left < right ? 1 : left > right ? -1 : 0);
  return sort === "date-asc" ? -newest : newest;
}

/** Keep only the prefix needed for shallow pages. Deep links and exports use
 * native stable sort once, avoiding quadratic insertion on large windows. */
export function transactionWindow<T extends Sortable>(sort: TxSort, end: number) {
  const ranked: Ranked<T>[] = [];
  const bounded = end <= 8192;
  let sorted = false;
  const times = new Map<string, number>();
  return {
    add(row: T, amount: number) {
      let time = times.get(row.date);
      if (time === undefined) {
        time = Date.parse(row.date);
        if (times.size < 4096) times.set(row.date, time);
      }
      const next = { row, time, amount };
      if (!bounded) {
        ranked.push(next);
        return;
      }
      // Stable batches keep only the best prefix, including ties in input order.
      if (end > 200) {
        if (sorted && compare(sort, next, ranked[end - 1]) >= 0) return;
        ranked.push(next);
        if (ranked.length >= end * 2) {
          ranked.sort((a, b) => compare(sort, a, b));
          ranked.length = end;
          sorted = true;
        }
        return;
      }
      if (ranked.length === end && compare(sort, next, ranked[end - 1]) >= 0) return;
      let lo = 0,
        hi = ranked.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (compare(sort, next, ranked[mid]) < 0) hi = mid;
        else lo = mid + 1;
      }
      ranked.splice(lo, 0, next);
      if (ranked.length > end) ranked.pop();
    },
    page(start: number, limit: number) {
      if (end > 200) ranked.sort((a, b) => compare(sort, a, b));
      // Avoid copying all ranking entries into an intermediate array for exports.
      const stop = Math.min(ranked.length, start + limit);
      const page = new Array<T>(Math.max(0, stop - start));
      for (let i = start; i < stop; i++) page[i - start] = ranked[i].row;
      return page;
    }
  };
}

export function sortTransactions<T extends Sortable>(
  rows: readonly T[],
  sort: TxSort,
  amountOf: (row: T) => number = (row) => row.amount
): T[] {
  const order = transactionWindow<T>(sort, Infinity);
  for (const row of rows) order.add(row, isDateSort(sort) ? 0 : amountOf(row));
  return order.page(0, rows.length);
}
