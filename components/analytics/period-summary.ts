import { pickBestWorstMonth } from "@/lib/analytics/best-month";
import type { AnalyticsData } from "@/lib/data";
import { addBooked } from "@/lib/utils";

/** Use posted amounts, never rounded monthly averages, to reconcile with the ledger. */
export function periodSummary(months: AnalyticsData["monthlyCashflow"]) {
  const active = months.filter((month) => month.income > 0 || month.expense > 0);
  const income = active.reduce((sum, month) => addBooked(sum, month.income), 0);
  const expense = active.reduce((sum, month) => addBooked(sum, month.expense), 0);
  const current = months.at(-1);
  const previous = months.at(-2);
  const currentActive = !!current && (current.expense > 0 || current.income > 0);
  return {
    income,
    expense,
    net: addBooked(income, -expense),
    activeCount: active.length,
    best: pickBestWorstMonth(active).best,
    currentActive,
    hasIncome: active.some((month) => month.income > 0),
    canCompareSpending: currentActive && !!previous && previous.expense > 0,
    canCompareRates: !!current && !!previous && current.income > 0 && previous.income > 0
  };
}
