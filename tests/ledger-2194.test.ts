import { expect, it } from "vitest";
import { createInitialState } from "@/lib/api/local/state";
import {
  deleteTransaction,
  transactionsPage,
  upsertAccount,
  upsertTransaction
} from "@/lib/api/local/ledger";
import { upsertLiability } from "@/lib/api/local/debts";
import { spentInMonth } from "@/lib/api/local/budgets";
import { analyticsPage } from "@/lib/api/local/overview";
import { categoryBreakdown, topCategories } from "@/lib/categories/breakdown";
import { matchesSearch } from "@/lib/transactions/search";
import { todayDay } from "@/lib/transactions/date";
import { balanceHistory } from "@/lib/accounts/balance-history";

function setup(currency = "RUB") {
  const state = createInitialState();
  const account = upsertAccount(state, { name: "Card", currency, balance: "20000" }, "POST");
  const categoryId = state.categories.find((c) => c.kind === "EXPENSE")!.id;
  const entry = { accountId: account.id, categoryId, type: "EXPENSE", date: todayDay() };
  return { state, entry };
}

it("recomputes the debt when a corrected currency payment costs the same on the card", () => {
  const { state, entry } = setup();
  const debt = upsertLiability(
    state,
    {
      name: "Loan",
      currency: "USD",
      balance: "100",
      minPayment: "20",
      paymentCategoryId: entry.categoryId
    },
    "POST"
  );
  const payment = { ...entry, entryCurrency: "USD", paymentLink: debt.id };
  const { id } = upsertTransaction(state, { ...payment, amount: "10", fxRate: "90" }, "POST");
  upsertTransaction(state, { ...payment, id, amount: "9", fxRate: "100" }, "PUT");
  expect(state.accounts[0].balance).toBe(19100);
  expect(state.liabilities[0].balance).toBe(91);
  expect(state.transactions[0].debtApplied).toBe(9);
  deleteTransaction(state, id);
  expect(state.liabilities[0].balance).toBe(100);
  expect(state.accounts[0].balance).toBe(20000);
});

it("keeps the receipt for reporting but values the future balance change at account rates", () => {
  const { state, entry } = setup("USD");
  upsertTransaction(
    state,
    { ...entry, date: "2099-01-02", amount: "9500", entryCurrency: "RUB", fxRate: "95" },
    "POST"
  );
  state.currencyRates = { RUB: 1, USD: 110 };
  const page = transactionsPage(state, new URLSearchParams());
  expect(page.totals?.expense).toBe(9500);
  expect(page.futureDated.net).toBe(-11000);
});

it("keeps 100,000 posted expenses to the cent in the list, day, budget and analytics", () => {
  const { state, entry } = setup();
  const row = upsertTransaction(state, { ...entry, amount: "250000.01" }, "POST");
  state.transactions = Array.from({ length: 100000 }, (_, i) => ({ ...row, id: String(i) }));
  const sum = 25000001000;
  const page = transactionsPage(state, new URLSearchParams("limit=50&page=2"));
  const analytics = analyticsPage(state);
  expect(page.transactions).toHaveLength(50);
  expect(page.pagination.total).toBe(100000);
  expect(page.dayTotals?.[entry.date].expense).toBe(sum);
  expect.soft(page.totals?.expense).toBe(sum);
  expect.soft(analytics.monthlyCashflow.at(-1)?.expense).toBe(sum);
  expect.soft(analytics.topExpenseCategories[0].total).toBe(sum);
  expect.soft(spentInMonth(state, entry.categoryId, entry.date.slice(0, 7))).toBe(sum);
  const options = { type: "EXPENSE" as const, colorOf: () => undefined, since: entry.date };
  expect.soft(categoryBreakdown(state.transactions, options)[0].value).toBe(sum);
  expect.soft(topCategories(state.transactions, options)[0].total).toBe(sum);
});

it("reconstructs the exact prior month after 100,000 booked movements", () => {
  const history = balanceHistory({
    accounts: [{ id: "card", name: "Card", type: "DEBIT_CARD", currency: "RUB", balance: 0 }],
    flows: Array.from({ length: 100000 }, () => ({
      accountId: "card", date: "2026-03-01", signed: -250000.01
    })),
    goalsNow: 0,
    goalMovements: [],
    months: ["2026-02", "2026-03"]
  });
  expect(history.accounts[0].values).toEqual([25000001000, 0]);
});

it("compares fractional thousands at the inclusive and exclusive boundary", () => {
  expect(matchesSearch("<=1,001к", "", 1001)).toBe(true);
  expect(matchesSearch(">1.001k", "", 1001)).toBe(false);
  expect(matchesSearch("1к-1,001к", "", 1001)).toBe(true);
});
