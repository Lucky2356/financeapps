import { describe, expect, it } from "vitest";

import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { todayDay } from "@/lib/transactions/date";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

// An operation is recorded in the currency of its account: a dollar card stores
// 100, not what that is worth. Balances were converted before being summed;
// operations were not, so every total added dollars to roubles as if they were
// the same unit. 100 $ at the default rate is 9 000 ₽.
const USD_RATE = 90;

it("пустой ответ не обновляет дату курсов", async () => {
  const client = new LocalApiClient(new MemoryStorageAdapter());
  const before = await client.get("/settings");
  await expect(client.post("/fx", { rates: { RUB: 1, USD: 0, EUR: -1 } })).rejects.toThrow();
  expect((await client.get("/settings")).currencyRatesUpdatedAt).toBe(before.currencyRatesUpdatedAt);
});

it("необычная трата сравнивается с историей в основной валюте", async () => {
  const { client, food, dollars } = await ledgerInTwoCurrencies();
  const expense = { type: "EXPENSE", accountId: dollars.id, categoryId: food?.id };
  for (let day = 10; day < 15; day++) {
    await client.post("/transactions", { ...expense, amount: "10", date: `2025-01-${day}` });
  }
  const row = await client.post("/transactions", {
    ...expense,
    amount: "40",
    date: "2025-01-20"
  });
  expect(row.unusual).toEqual({ amount: 3600, usual: 900, currency: "RUB" });
});

async function ledgerInTwoCurrencies() {
  const client = new LocalApiClient(new MemoryStorageAdapter());
  const roubles = await client.post("/accounts", {
    name: "Рублёвая карта",
    type: "DEBIT_CARD",
    balance: "100000"
  });
  const dollars = await client.post("/accounts", {
    name: "Долларовая карта",
    type: "DEBIT_CARD",
    balance: "1000",
    currency: "USD"
  });
  const categories = await client.get("/categories");
  const food = categories.categories.find((category) => category.name === "Продукты");
  const today = todayDay();

  await client.post("/transactions", {
    amount: "1000",
    type: "EXPENSE",
    accountId: roubles.id,
    categoryId: food?.id,
    date: today,
    description: "Продукты дома"
  });
  await client.post("/transactions", {
    amount: "100",
    type: "EXPENSE",
    accountId: dollars.id,
    categoryId: food?.id,
    date: today,
    description: "Продукты в поездке"
  });

  // 1 000 ₽ + 100 $ = 1 000 + 9 000 = 10 000 ₽.
  return { client, food, dollars, expected: 1000 + 100 * USD_RATE };
}

describe("money in more than one currency", () => {
  it("keeps each account's own currency when the display one changes", async () => {
    const { client, expected } = await ledgerInTwoCurrencies();

    // Switching the currency of the app used to stamp it onto every account
    // without touching the amounts, so 100 000 ₽ started reading as 100 000 $.
    await client.put("/settings", { currency: "USD" });

    const accounts = await client.get("/accounts");
    expect(accounts.currency).toBe("USD");
    expect(accounts.accounts.find((account) => account.name === "Рублёвая карта")?.currency).toBe(
      "RUB"
    );
    expect(accounts.accounts.find((account) => account.name === "Долларовая карта")?.currency).toBe(
      "USD"
    );
    // 100 000 ₽ − 1 000 ₽ spent = 99 000 ₽ → 1 100 $, plus 900 $ left on the
    // dollar card. Totals are converted, not relabelled.
    expect(accounts.totalBalance).toBeCloseTo(99_000 / USD_RATE + 900, 2);

    // And the same for the operations: the month is now counted in dollars.
    const analytics = await client.get("/analytics");
    const thisMonth = analytics.monthlyCashflow[analytics.monthlyCashflow.length - 1];
    expect(thisMonth.expense).toBeCloseTo(expected / USD_RATE, 2);
  });

  it("adds up the month on the analytics screen by converting first", async () => {
    const { client, expected } = await ledgerInTwoCurrencies();

    const analytics = await client.get("/analytics");
    const thisMonth = analytics.monthlyCashflow[analytics.monthlyCashflow.length - 1];
    expect(thisMonth.expense).toBe(expected);

    const groceries = analytics.topExpenseCategories.find(
      (category) => category.category === "Продукты"
    );
    expect(groceries?.total).toBe(expected);
  });

  it("fills the plan/fact cell with the converted amount", async () => {
    const { client, food, expected } = await ledgerInTwoCurrencies();

    const plan = await client.get("/plan");
    const month = plan.months.find((entry) => entry.month === todayDay().slice(0, 7));
    expect(month?.cells[food?.id ?? ""]?.fact).toBe(expected);
    expect(month?.expense.fact).toBe(expected);
  });

  it("measures a limit against converted spending", async () => {
    const { client, food, expected } = await ledgerInTwoCurrencies();
    // The limit is set in the base currency, so the spending has to be in it too.
    await client.post("/budgets", { categoryId: food?.id, limitAmount: "9000" });

    const budgets = await client.get("/budgets");
    const budget = budgets.budgets.find((item) => item.categoryId === food?.id);
    expect(budget?.spent).toBe(expected);
    expect(budget?.isExceeded).toBe(true);
  });

  it("hands the ledger row its worth in the base currency, keeping the original", async () => {
    const { client } = await ledgerInTwoCurrencies();

    const ledger = await client.get("/transactions");
    const abroad = ledger.transactions.find((row) => row.description === "Продукты в поездке");
    const home = ledger.transactions.find((row) => row.description === "Продукты дома");

    // The row still says what was actually paid…
    expect(abroad?.amount).toBe(100);
    // …and carries what that is worth, which is what the totals add up.
    expect(abroad?.baseAmount).toBe(100 * USD_RATE);
    // A row already in the base currency carries nothing extra.
    expect(home?.baseAmount).toBeUndefined();
  });

  it("plans a repeating payment abroad in the base currency", async () => {
    const { client, food, dollars } = await ledgerInTwoCurrencies();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    await client.post("/recurring", {
      amount: "50",
      type: "EXPENSE",
      accountId: dollars.id,
      categoryId: food?.id,
      frequency: "MONTHLY",
      // Местный день, а не UTC: к востоку от Гринвича после полуночи
      // «завтра» по UTC — это ещё сегодня, и платёж попадал в окно дважды.
      nextDate: todayDay(tomorrow),
      description: "Подписка",
      isActive: "true"
    });

    const forecast = await client.get("/forecast");
    // 50 $ a month is 4 500 ₽ of planned spending, not 50 ₽.
    expect(forecast.plannedExpense30d).toBe(50 * USD_RATE);
  });
});
