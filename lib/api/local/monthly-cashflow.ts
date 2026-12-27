import { addBooked, roundMoney } from "@/lib/utils";
import type { TransactionRow } from "@/types/finance";

/** Input has already been converted and filtered for transfers and sales.
 * Keep calendar months in caller order, including empty months. */
export function monthlyTotals(
  rows: readonly TransactionRow[],
  keys: string[],
  onExpense: (row: TransactionRow, month: string) => void
) {
  const months = keys.map((month) => ({ month, income: 0, expense: 0 }));
  const index = new Map(months.map((m) => [m.month, m]));
  for (const row of rows) {
    const current = index.get(row.date.slice(0, 7));
    if (!current) continue;
    if (row.type === "INCOME") current.income = addBooked(current.income, row.amount);
    else if (row.type === "EXPENSE") {
      current.expense = addBooked(current.expense, row.amount);
      onExpense(row, current.month);
    }
  }
  return months.map(({ month, income, expense }) => ({
    month,
    income: roundMoney(income),
    expense: roundMoney(expense)
  }));
}
