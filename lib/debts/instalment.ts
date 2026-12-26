import { monthKey, type AutoPayLiability } from "@/lib/debts/auto-pay";
import { roundMoney } from "@/lib/utils";
import type { TransactionRow } from "@/types/finance";

// A postdated payment has already reduced both balances. Only the gap to the
// minimum for its own calendar month belongs in the plan. Never post that gap.
export function instalment<T extends AutoPayLiability>(
  debt: T,
  rows: readonly TransactionRow[],
  today = new Date()
): T & { remainingDue?: number; futureDue?: Record<string, number> } {
  const month = monthKey(today);
  const paid = new Map<string, number>();
  const legacy = new Set<string>();
  for (const row of rows) {
    if (row.type !== "EXPENSE" || row.liabilityId !== debt.id) continue;
    const day = row.date.slice(0, 7);
    if (day < month) continue;
    if (row.debtApplied === undefined) legacy.add(day);
    else paid.set(day, (paid.get(day) ?? 0) + Math.round(row.debtApplied * 100));
  }
  if (!paid.size) return debt;
  const result = { ...debt };
  for (const [key, cents] of paid) {
    if (legacy.has(key)) continue;
    const gap = roundMoney(Math.max(0, debt.minPayment - cents / 100));
    if (key !== month) {
      if (result.futureDue === debt.futureDue) result.futureDue = { ...debt.futureDue };
      result.futureDue![key] = gap;
    } else if (!gap) result.lastPaidMonth = key;
    else {
      result.remainingDue = gap;
      if (result.lastPaidMonth === key) result.lastPaidMonth = undefined;
    }
  }
  return result;
}
