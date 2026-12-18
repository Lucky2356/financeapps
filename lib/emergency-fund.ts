// Builds the emergency-fund status (reserve vs. target) shared by the web and
// desktop dashboard builders, so the metric is computed identically in both.

import type { EmergencyFundStatus } from "@/types/finance";
import { clamp, roundMoney } from "@/lib/utils";

export function buildEmergencyFund(params: {
  savingsBalance: number;
  averageMonthlyExpense: number;
  targetMonths: number;
}): EmergencyFundStatus {
  const { savingsBalance, averageMonthlyExpense, targetMonths } = params;
  // With no spending on record there is nothing for the reserve to cover, so
  // money set aside counts as a full reserve. Reporting 0 months while the bar
  // read 100% put a "critical: low reserve" beside a full bar and took 25
  // points off the health score of someone with half a million saved.
  const months =
    averageMonthlyExpense > 0
      ? savingsBalance / averageMonthlyExpense
      : savingsBalance > 0
        ? targetMonths
        : 0;
  const targetAmount = roundMoney(targetMonths * averageMonthlyExpense);
  const progress =
    targetAmount > 0
      ? clamp(Math.round((savingsBalance / targetAmount) * 100), 0, 100)
      : savingsBalance > 0
        ? 100
        : 0;

  return {
    amount: roundMoney(savingsBalance),
    months: Math.round(months * 10) / 10,
    targetMonths,
    targetAmount,
    progress
  };
}
