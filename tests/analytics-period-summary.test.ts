import { describe, expect, it } from "vitest";

import { periodSummary } from "@/components/analytics/period-summary";

const row = (month: string, income: number, expense: number) => ({
  month,
  income,
  expense,
  savings: income - expense,
  savingsRate: income ? (100 * (income - expense)) / income : 0
});

describe("analytics period summary", () => {
  it("reconciles posted cents and does not rank an unrecorded month above an active month", () => {
    const result = periodSummary([row("A", 0.1, 0.31), row("B", 0.2, 0.32), row("C", 0, 0)]);
    expect(result).toMatchObject({
      income: 0.3,
      expense: 0.63,
      net: -0.33,
      best: "B",
      activeCount: 2,
      canCompareSpending: false,
      canCompareRates: false
    });
  });
  it("requires a real baseline and an income before comparing savings rates", () => {
    const result = periodSummary([row("A", 0, 0), row("B", 0, 50)]);
    expect(result).toMatchObject({
      best: "—",
      hasIncome: false,
      currentActive: true,
      canCompareSpending: false,
      canCompareRates: false
    });
  });
  it("allows spending comparisons even when income was not recorded", () => {
    expect(periodSummary([row("A", 0, 100), row("B", 0, 50)])).toMatchObject({
      canCompareSpending: true,
      canCompareRates: false
    });
  });
});
