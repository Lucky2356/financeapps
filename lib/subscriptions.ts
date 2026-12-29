import { addBooked, roundMoney } from "@/lib/utils";
import type { RecurringTransactionRow } from "@/types/finance";
import { countableAmount } from "@/lib/transactions/base-amount";

export type SubscriptionItem = RecurringTransactionRow & {
  /** Cost normalized to one month. */
  monthlyEquivalent: number;
  /** Cost over a year. */
  annualCost: number;
};

export type SubscriptionSummary = {
  items: SubscriptionItem[];
  totalMonthly: number;
  totalAnnual: number;
};

function annualCost(row: RecurringTransactionRow) {
  const periods = row.frequency === "WEEKLY" ? 52 : row.frequency === "YEARLY" ? 1 : 12;
  return roundMoney(countableAmount(row) * periods);
}

export function monthlyCost(rows: RecurringTransactionRow[]) {
  return roundMoney(rows.reduce((sum, row) => addBooked(sum, annualCost(row)), 0) / 12);
}

// Treats active recurring EXPENSE templates as recurring subscriptions/payments,
// normalizing each to its monthly-equivalent and annual cost so the user can see
// what regular payments really cost per year. Pure and testable.
export function summarizeSubscriptions(rows: RecurringTransactionRow[]): SubscriptionSummary {
  const items: SubscriptionItem[] = rows
    .filter((row) => row.isActive && row.type === "EXPENSE")
    .map((row) => {
      const cost = annualCost(row);
      return { ...row, monthlyEquivalent: roundMoney(cost / 12), annualCost: cost };
    })
    .sort((left, right) => right.monthlyEquivalent - left.monthlyEquivalent);

  const totalAnnual = items.reduce((sum, item) => addBooked(sum, item.annualCost), 0);
  return { items, totalMonthly: roundMoney(totalAnnual / 12), totalAnnual };
}
