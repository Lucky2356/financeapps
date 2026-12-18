import { monthKey, type AutoPayLiability } from "@/lib/debts/auto-pay";
import { roundMoney } from "@/lib/utils";
import type { TransactionRow } from "@/types/finance";

// Derive from the book on each read. A partial instalment must survive undo,
// sync and older versions that marked even a partial payment as paid.
export function instalment<T extends AutoPayLiability>(
  debt: T,
  rows: readonly TransactionRow[],
  today = new Date()
): T & { remainingDue?: number } {
  const month = monthKey(today);
  const payments = rows.filter(
    (row) => row.type === "EXPENSE" && row.liabilityId === debt.id && row.date.slice(0, 7) === month
  );
  if (!payments.length || payments.some((p) => p.debtApplied === undefined || p.autoPaid))
    return debt;
  const paid = payments.reduce((sum, p) => sum + (p.debtApplied ?? 0), 0);
  const remaining = roundMoney(Math.max(0, debt.minPayment - paid));
  if (!remaining) return { ...debt, lastPaidMonth: month };
  return {
    ...debt,
    remainingDue: remaining,
    lastPaidMonth: debt.lastPaidMonth === month ? undefined : debt.lastPaidMonth
  };
}
