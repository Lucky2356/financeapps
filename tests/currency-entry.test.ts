import { expect, it } from "vitest";
import { debtsPage, upsertLiability } from "@/lib/api/local/debts";
import { budgetWarningFor, upsertBudget } from "@/lib/api/local/budgets";
import { CashflowForecastService } from "@/services/CashflowForecastService";
import { createInitialState } from "@/lib/api/local/state";
import { createSplit, createTransfer, transactionsPage, upsertAccount, upsertTransaction } from "@/lib/api/local/ledger";
import { countingState, inBase } from "@/lib/api/local/money";
import { dayMove } from "@/lib/investments/day-move";
import { analyticsPage } from "@/lib/api/local/overview";
import { openingBalances } from "@/lib/api/local/plan";
import { transactionRowSchema } from "@/lib/api/local/schemas";
import { exchange, parseRate } from "@/lib/transactions/fx";

const date = "2026-10-15";
function fixture(currency = "USD") {
  const state = createInitialState();
  const a = upsertAccount(state, { name: "A", balance: "20000", currency: "RUB" }, "POST");
  const b = upsertAccount(state, { name: "B", balance: "0", currency }, "POST");
  const transfer = { date, amount: "9500", fromAccountId: a.id, toAccountId: b.id };
  return { state, a, b, transfer };
}

it.each(["USD", "EUR"])("records both legs at the chosen %s rate", currency => {
  const { state, a, b, transfer } = fixture(currency);
  const rows = createTransfer(state, { ...transfer, fxRate: "95,00" }).transactions;
  expect(rows.map(r => r.amount)).toEqual([9500, 100]);
  expect(transactionRowSchema.parse(rows[1]).transferRate).toBe(95);
  expect(state.accounts.find(x => x.id === b.id)?.balance).toBe(100);
  expect(state.accounts.find(x => x.id === a.id)?.balance).toBe(10500);
  expect(transactionsPage(state, new URLSearchParams()).dayTotals?.[date]).toEqual({ income: 0, expense: 0 });
  createTransfer(state, { fromAccountId: b.id, toAccountId: a.id, amount: "100", date, fxRate: "95" });
  expect(state.accounts.find(x => x.id === a.id)?.balance).toBe(20000);
});

it("ignores stale rates on like currencies", () => {
  const { state, transfer } = fixture("RUB");
  expect(createTransfer(state, { ...transfer, fxRate: "99" }).transactions[1].amount).toBe(9500);
});

it.each(["0", "-2", "Infinity", "", "2x"])("rejects rate %s before either leg", fxRate => {
  const { state, transfer } = fixture();
  expect(() => createTransfer(state, { ...transfer, fxRate })).toThrow();
  expect(state.transactions).toHaveLength(0);
});

it("rounds cross currency pairs", () => {
  expect(exchange(10, "EUR", "USD", parseRate("1,1255"))).toBe(11.26);
});

it.each(["EXPENSE", "INCOME"])("books %s in account currency and totals the complete day", type => {
  const { state, a } = fixture();
  const categoryId = state.categories.find(c => c.kind === type)!.id;
  for (let i = 0; i < 12; i++) {
    const row = upsertTransaction(state, { date, type, accountId: a.id, categoryId,
      amount: "2", entryCurrency: "EUR", fxRate: "101.25" }, "POST");
    expect(row.amount).toBe(202.5);
    expect(transactionRowSchema.parse(row).original?.amount).toBe(2);
  }
  const page = transactionsPage(state, new URLSearchParams("limit=10&page=2"));
  expect(page.transactions).toHaveLength(2);
  expect(page.dayTotals?.[date]?.[type === "INCOME" ? "income" : "expense"]).toBe(2430);
});

it("keeps the rounded total across a split", () => {
  const { state, a } = fixture();
  const parts = state.categories.filter(c => c.kind === "EXPENSE").slice(0, 2)
    .map(c => ({ categoryId: c.id, amount: "1" }));
  const rows = createSplit(state, { date, accountId: a.id, type: "EXPENSE",
    entryCurrency: "USD", fxRate: "90.005", parts: JSON.stringify(parts) });
  expect(rows.map(r => r.amount)).toEqual([90.01, 90]);
});

it("rewinds confirmed purchases and their reversals independently", () => {
  const { state, a } = fixture();
  state.investments.purchaseDebits = [{ id: "p", ticker: "T", accountId: a.id,
    accountName: a.name, amount: 500, date, reversedOn: "2026-11-03" }];
  const opening = openingBalances(state);
  expect(["2026-10", "2026-11", "2026-12"].map(month => opening(month, false)))
    .toEqual([20000, 19500, 20000]);
});

it("uses the actual debt currency paid and caps the final payment", () => {
  const { state, a } = fixture();
  const categoryId = state.categories.find(c => c.kind === "EXPENSE")!.id;
  const debt = upsertLiability(state, { name: "Loan", currency: "USD", balance: "15",
    minPayment: "10", paymentCategoryId: categoryId }, "POST");
  upsertTransaction(state, { accountId: a.id, categoryId, amount: "10", type: "EXPENSE",
    entryCurrency: "USD", fxRate: "95", paymentLink: debt.id, date }, "POST");
  expect(state.liabilities[0].balance).toBe(5);
  expect(debtsPage(state).totals?.monthly).toBe(450);
});

it("warns only above the carried limit", () => {
  const { state, a } = fixture();
  const categoryId = state.categories.find(c => c.kind === "EXPENSE")!.id;
  upsertBudget(state, { categoryId, month: "2026-09", rollover: "true", limitAmount: "100" });
  const add = (amount: string) => upsertTransaction(state, { accountId: a.id, categoryId,
    amount, date, type: "EXPENSE" }, "POST");
  expect(budgetWarningFor(state, add("200"))).toBeNull();
  expect(budgetWarningFor(state, add("0.01"))).toMatchObject({ spent: 200.01, limit: 200 });
});

it("reserves the unpaid monthly instalment after its due date, only once", () => {
  const { state } = fixture();
  const debt = upsertLiability(state, { name: "Loan", balance: "100",
    minPayment: "10", dueDay: "1", autoPay: "false" }, "POST");
  const forecast = (lastPaidMonth?: string) => new CashflowForecastService().build({
    source: "database", currency: "RUB", today: new Date(2026, 9, 15), horizonDays: 5,
    accounts: state.accounts, goals: [], recurringTransactions: [],
    liabilities: [{ ...debt, lastPaidMonth }]
  });
  expect(forecast().events.map(e => e.amount)).toEqual([10]);
  expect(forecast("2026-10").events).toEqual([]);
  expect(state.transactions).toHaveLength(0);
});

it("uses the chosen rate in the spending report and the live rate to rewind cash", () => {
  const { state, b } = fixture();
  const categoryId = state.categories.find(c => c.kind === "EXPENSE")!.id;
  upsertTransaction(state, { date, accountId: b.id, type: "EXPENSE", categoryId,
    amount: "9500", entryCurrency: "RUB", fxRate: "95" }, "POST");
  state.currencyRates = { RUB: 1, USD: 110 };
  const page = transactionsPage(state, new URLSearchParams());
  expect(page.transactions[0].amount).toBe(100);
  expect(page.totals?.expense).toBe(9500);
  const based = inBase(state);
  expect(countingState(based, false).transactions[0].amount).toBe(9500);
  expect(openingBalances(based)("2026-10", false)).toBe(20000);
  expect(openingBalances(based)("2026-11", false)).toBe(9000);
});

it("converts future entries before netting accounts", () => {
  const { state, b } = fixture();
  const categoryId = state.categories.find(c => c.kind === "EXPENSE")!.id;
  upsertTransaction(state, { date: "2099-12-01", accountId: b.id, type: "EXPENSE",
    categoryId, amount: "10" }, "POST");
  expect(transactionsPage(state, new URLSearchParams()).futureDated.net).toBe(-900);
});

it("keeps cents in six-month totals, category sums and averages", () => {
  const { state, a } = fixture();
  const categoryId = state.categories.find(c => c.kind === "EXPENSE")!.id;
  for (const amount of ["0.1", "0.2"]) upsertTransaction(state, {
    date: new Date().toISOString().slice(0, 10), accountId: a.id, type: "EXPENSE", categoryId, amount
  }, "POST");
  const analytics = analyticsPage(state);
  expect(analytics.avgMonthlyExpense).toBe(0.3);
  expect(analytics.topExpenseCategories[0].total).toBe(0.3);
});

it("weights clean day moves by previous prices and skips unavailable quotes", () => {
  const result = dayMove([
    { ticker: "A", currentValue: 110, quantity: 1 },
    { ticker: "B", currentValue: 187, accruedInterest: 3.5, quantity: 2 },
    { ticker: "C", currentValue: 50, quantity: 1 },
    { ticker: "D", currentValue: 0, quantity: 1 }
  ], new Map([["A", 10], ["B", -10], ["D", -100]]));
  expect(result.previous).toBeCloseTo(300);
  expect(result.delta).toBeCloseTo(-10);
  expect(result.percent).toBeCloseTo(-100 / 30);
});
