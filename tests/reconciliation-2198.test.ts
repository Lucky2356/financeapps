import { expect, it } from "vitest";

import { compareMonths } from "@/lib/analytics/compare-months";
import { computeDailyAllowance } from "@/lib/analytics/daily-allowance";
import { buildMonthRecap, type RecapRow } from "@/lib/analytics/month-recap";
import { detectPayday } from "@/lib/analytics/payday";
import { buildWeekRecap } from "@/lib/analytics/week-recap";
import { buildYearRecap } from "@/lib/analytics/year-recap";
import { buildPeriodReport, buildYoY } from "@/lib/reports/period-report";
import { tripView } from "@/lib/trips/trips";

it("reconciles multi-year statements against independent integer-cent controls", () => {
  const rows: RecapRow[] = [];
  const category = { id: "food", label: "Food" };
  const expected = new Map<number, number>();
  for (const year of [2024, 2025, 2026]) {
    let cents = 0;
    for (let i = 0; i < 40_000; i++) {
      const price = i === 0 ? 99_999_999_999 : (i % 7) + year - 2023;
      cents += price;
      rows.push({
        date: year + (year === 2024 ? "-02-29" : "-02-28"),
        categoryId: category.id,
        category: category.label,
        type: "EXPENSE",
        amount: price / 100
      });
    }
    expected.set(year, cents / 100);
  }
  const statement = rows.map((row) => ({ ...row, category }));
  const today = "2026-12-31";
  const capital = { start: 0, end: 0 };
  for (const [year, value] of expected) {
    const month = year + "-02";
    const report = buildPeriodReport(statement, year + "-01-01", year + "-12-31");
    expect(report.totals.expense).toBe(value);
    expect(report.monthly[0].expense).toBe(value);
    expect(report.topCategories[0].total).toBe(value);
    expect(buildMonthRecap({ month, rows }).expense).toBe(value);
    expect(compareMonths({ rows, today, a: month, b: year + "-01" }).totals.expenseA).toBe(value);
    expect(buildYearRecap({ rows, year, today, capital, cushion: capital }).expense).toBe(value);
    const yoy = buildYoY(statement, year);
    expect(yoy.current.expense).toBe(value);
    expect(yoy.previous.expense).toBe(expected.get(year - 1) ?? 0);
  }
}, 20_000);

it("does not promise more than the remaining budget or a new month’s allowance", () => {
  const a = computeDailyAllowance({
    today: "2026-09-25",
    income: 100,
    averageIncome: 0,
    upcoming: 0,
    spentBeforeToday: 0,
    spentToday: 0,
    spentYesterday: 0
  });
  expect(a.perDay).toBe(16.66);
  const week = buildWeekRecap({
    today: new Date(2026, 8, 29),
    perDay: 40,
    spentToday: 25,
    rows: [{ date: "2026-09-23", type: "EXPENSE", amount: 3, categoryId: "c", category: "Food" }]
  });
  expect(week).toMatchObject({ allowance: 55, allowanceThrough: "2026-09-30" });
});

it("recognizes Cyrillic salary abbreviations even alongside larger unrelated income", () => {
  expect(
    detectPayday(
      ["2026-04", "2026-05"].flatMap((month) => [
        { category: "ЗП", date: month + "-12", amount: 400 },
        { category: "Sale", date: month + "-19", amount: 500 }
      ])
    )
  ).toBe(12);
});

it("converts trip spending once per purchase and reconciles the category totals", () => {
  const date = "2026-07-01";
  const result = tripView(
    { id: "t", name: "Trip", from: date, to: "2026-07-06", budget: 100, currency: "USD", tag: "t" },
    ["a", "b", "c"].map((id) => ({ date, category: id, categoryId: id, tags: ["t"], amount: 1 })),
    date,
    1.005
  );
  expect(result.spent).toBe(3.03);
  expect(result.byCategory.map((row) => row.amount)).toEqual([1.01, 1.01, 1.01]);
  expect(result.perDayLeft).toBe(16.16);
});
