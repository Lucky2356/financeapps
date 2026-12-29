import { it, expect } from "vitest";
import { createInitialState } from "@/lib/api/local/state";
import { transactionsPage, upsertAccount, upsertTransaction } from "@/lib/api/local/ledger";
import { spentInMonth } from "@/lib/api/local/budgets";
import { DebtPayoffService } from "@/services/DebtPayoffService";

it("keeps cents across 500,000 expenses over ten calendar years", () => {
  const state = createInitialState();
  const account = upsertAccount(state, { name: "Synthetic", balance: "10000000" }, "POST");
  const categoryId = state.categories.find(c => c.kind === "EXPENSE")!.id;
  const row = upsertTransaction(state, { accountId: account.id, categoryId,
    type: "EXPENSE", amount: "12.34", date: "2016-01-01" }, "POST");
  const dates = Array.from({ length: 120 }, (_, i) => new Date(Date.UTC(2016, i, 1)).toISOString());
  state.transactions = Array.from({ length: 500_000 }, (_, i) => ({ ...row, id: String(i), date: dates[i % 120] }));
  const page = transactionsPage(state, new URLSearchParams("limit=50&page=2"));
  expect(page.transactions).toHaveLength(50);
  expect(page.pagination.total).toBe(500_000);
  expect(page.totals?.expense).toBe(6_170_000);
  for (const [i, date] of dates.entries()) {
    expect(page.dayTotals?.[date.slice(0, 10)].expense).toBe((i < 80 ? 4167 : 4166) * 1234 / 100);
  }
  expect(spentInMonth(state, categoryId, "2016-01")).toBe(4167 * 1234 / 100);
}, 60_000);

it("compares 10,000 loan estimates with a monthly ledger", () => {
  const service = new DebtPayoffService();
  for (let i = 0; i < 10_000; i++) {
    const principal = 100 + ((i * 7919) % 5000000) / 100;
    const apr = (i % 301) / 10;
    const payment = Math.ceil(principal * (apr / 1200 + 1 / (1 + i % 180)) * 100) / 100;
    let balance = principal, interest = 0, months = 0;
    while (balance > 1e-7 && months < 500) {
      const accrued = balance * apr / 1200;
      interest += accrued;
      balance += accrued - payment;
      months++;
    }
    const result = service.estimate(principal, apr, payment);
    expect(result?.months).toEqual(months);
    expect(result?.interest).toBeCloseTo(interest, 2);
  }
}, 30_000);
