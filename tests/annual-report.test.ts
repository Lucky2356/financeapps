import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { addRealizedEvent, dividendIncome, investmentTotals } from "@/lib/api/local/investments";
import { createInitialState } from "@/lib/api/local/state";
import { balanceHistory } from "@/lib/accounts/balance-history";
import { buildEmergencyFund } from "@/lib/emergency-fund";
import { buildYoY } from "@/lib/reports/period-report";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 2, 15, 12));
});
afterEach(() => vi.useRealTimers());

async function fixture() {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  const card = await api.post("/accounts", { name: "Card", type: "DEBIT_CARD", balance: "10000" });
  const reserve = await api.post("/accounts", { name: "Reserve", type: "SAVINGS", balance: "2000" });
  const categories = (await api.get("/categories")).categories;
  const categoryId = categories.find(item => item.kind === "EXPENSE")!.id;
  const spend = (date: string, amount: string) => api.post("/transactions", {
    date, amount, accountId: card.id, categoryId, type: "EXPENSE"
  });
  return { api, card, reserve, spend, categoryId };
}

it("reconciles cash, category, month, day and transfer inclusion at the same cutoff", async () => {
  const { api, card, reserve, spend } = await fixture();
  await spend("2026-03-15", "75.25");
  await spend("2026-03-16", "400");
  await spend("2026-10-01", "500");
  await api.post("/transactions", {
    action: "transfer", fromAccountId: card.id, toAccountId: reserve.id,
    amount: "350", date: "2026-03-02"
  });
  const report = await api.get("/year-recap?year=2026");
  expect(report).toMatchObject({
    through: "2026-03-15", operations: 1, saved: -75.25,
    capital: { start: 12000, end: 11924.75 },
    cushion: { start: 2000, end: 2350 },
    months: [{ month: "2026-03", expense: 75.25 }],
    biggest: { amount: 75.25 }, top: [{ amount: 75.25, share: 100 }]
  });
  const withTransfers = await api.get("/year-recap?year=2026&transfers=1");
  expect(withTransfers).toMatchObject({ income: 350, expense: 425.25, saved: -75.25, operations: 3 });
  expect(withTransfers.capital).toEqual(report.capital);
  expect((await api.get("/month-recap?month=2026-03")).expense).toBe(report.expense);
});

it("uses the available history for the reserve and keeps cents", async () => {
  const { api, spend } = await fixture();
  await spend("2026-03-04", "500");
  expect((await api.get("/dashboard")).emergencyFund.months).toBe(4);
  expect(buildEmergencyFund({ savingsBalance: 2.45, averageMonthlyExpense: 1.15, targetMonths: 3 }))
    .toMatchObject({ amount: 2.45, targetAmount: 3.45 });
});

it("rewinds same-month future goal and investment flows at the cutoff", () => {
  const history = balanceHistory({
    accounts: [{ id: "c", name: "Card", type: "CASH", balance: 700, currency: "RUB" }],
    flows: [{ accountId: "c", signed: -300, date: "2026-03-25" }],
    goalsNow: 200, goalMovements: [{ amount: 200, date: "2026-03-16" }],
    months: ["2026-02", "2026-03"], through: "2026-03-15"
  });
  expect(history.goals).toEqual([0, 0]);
  expect(history.accounts[0].values).toEqual([1000, 1000]);
});

it("compares through the same date including leap day and ignores later postings", () => {
  const rows = ["2023-02-28", "2023-03-01", "2024-02-29", "2024-03-01"].map(date => ({
    date, amount: 100, type: "INCOME", category: { id: "x", label: "Salary" }
  }));
  expect(buildYoY(rows, 2024, "2024-02-29")).toMatchObject({
    current: { income: 100 }, previous: { income: 100 }, incomeChangePct: 0
  });
  expect(buildYoY(rows, 2024).current.income).toBe(200);
});

it("converts dividends for both views and stops at today, including in leap years", () => {
  const state = createInitialState();
  state.currencyRates = { RUB: 1, USD: 90 };
  vi.setSystemTime(new Date(2024, 1, 29, 15));
  for (const [date, currency, amount] of [
    ["2023-02-28", "RUB", 20],
    ["2023-03-01", "USD", 2],
    ["2024-02-29", "RUB", 3],
    ["2024-03-01", "USD", 100]
  ]) addRealizedEvent(state, { type: "DIVIDEND", ticker: "T", date, currency, amount });
  expect(dividendIncome(state)).toEqual({
    total: 203, lastTwelveMonths: 183, byYear: [{ year: 2024, total: 3 }, { year: 2023, total: 200 }]
  });
  expect(investmentTotals(state, [])).toMatchObject({ dividends: 203, dividends12m: 183, total: 203 });
});
