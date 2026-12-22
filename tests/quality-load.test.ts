import { expect, it } from "vitest";
import { createInitialState } from "@/lib/api/local/state";
import { transactionsPage } from "@/lib/api/local/ledger-views";
import { upsertAccount, upsertTransaction } from "@/lib/api/local/ledger";
import { financeInput } from "@/lib/api/local/overview";
import { inBase } from "@/lib/api/local/money";

// Run one size per process for a meaningful worker peak. CI exercises a small book.
it("reconciles five years of mixed currencies against independent integer totals", () => {
  const size = Number(process.env.LEDGER_SIZE ?? 5000);
  const state = createInitialState();
  state.currencyRates.USD = 90;
  const seed = ["RUB", "USD"].map((currency) => {
    const account = upsertAccount(state, { name: currency, currency, balance: "3000" }, "POST");
    return upsertTransaction(
      state,
      {
        amount: 5,
        accountId: account.id,
        categoryId: "cat-food",
        type: "EXPENSE",
        description: "кофе",
        date: "2025-02-01"
      },
      "POST"
    );
  });
  const dates = Array.from({ length: 1826 }, (_, i) =>
    new Date(Date.UTC(2021, 0, i + 1)).toISOString()
  );
  let income = 0,
    expense = 0;
  state.transactions = Array.from({ length: size }, (_, i) => {
    const cents = ((i * 7919) % 50000) + 1;
    const usd = i % 3 === 0;
    const base = cents * (usd ? 90 : 1);
    if (i % 7 === 0) income += base;
    else expense += base;
    return {
      ...seed[Number(usd)],
      id: "item-" + i,
      amount: cents / 100,
      type: i % 7 === 0 ? "INCOME" : "EXPENSE",
      date: dates[(i * 137) % dates.length]
    };
  });
  const times = [];
  for (let run = 0; run < (process.env.LEDGER_SIZE ? 3 : 1); run++) {
    const start = performance.now();
    const page = transactionsPage(state, new URLSearchParams());
    const middle = performance.now();
    const sorted = transactionsPage(state, new URLSearchParams("sort=amount-desc"));
    const end = performance.now();
    financeInput(inBase(state));
    times.push([middle - start, end - middle, performance.now() - end].map(Math.round));
    expect(page.pagination.total).toBe(size);
    expect(page.totals).toEqual({ income: income / 100, expense: expense / 100 });
    expect(sorted.totals).toEqual(page.totals);
    expect(Object.keys(page.dayTotals!)).toHaveLength(1826);
  }
  if (process.env.LEDGER_SIZE)
    process.stdout.write(
      JSON.stringify({
        size,
        times,
        peakKiB: process.resourceUsage().maxRSS
      }) + "\n"
    );
}, 120000);
