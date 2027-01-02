import { expect, it } from "vitest";
import { createTransfer, upsertAccount } from "@/lib/api/local/ledger";
import { createInitialState } from "@/lib/api/local/state";
import { readableState } from "@/lib/api/local/backup-restore";
import { mergeBooks } from "@/lib/sync/merge";
import { consistentTransfer, quote } from "@/lib/transactions/fx";
import { convert, CURRENCY_CODES } from "@/lib/currency";
import { roundMoney } from "@/lib/utils";

it("round-trips both original and legacy USD/EUR half-cent bookings", () => {
  const state = createInitialState();
  state.currencyRates = { ...state.currencyRates, USD: 90, EUR: 92 };
  const [a, b] = ["USD", "EUR"].map(currency =>
    upsertAccount(state, { name: currency, balance: "500", currency }, "POST"));
  const { transactions } = createTransfer(state, {
    amount: "100.05", fromAccountId: a.id, toAccountId: b.id
  });
  expect(transactions[1].amount).toBe(97.88);
  expect(transactions[0].transferRate).toBe(90 / 92);
  for (const rate of [90 / 92, 0.978260869565]) {
    for (const row of transactions) row.transferRate = rate;
    expect(readableState(state)).toBeTruthy();
    expect(() => mergeBooks(state, state, state)).not.toThrow();
  }
  expect(consistentTransfer(100.05, 97.89, "USD", "EUR", 0.978260869565, 0.978260869565)).toBe(false);
  expect(consistentTransfer(500, 50, "RUB", "USD", 100, 100)).toBe(false);
});

it("checks automatic, historical, manual and target transfers across currency pairs", () => {
  let checked = 0;
  for (const from of CURRENCY_CODES) {
    for (const to of CURRENCY_CODES) {
      if (from === to) continue;
      for (let i = 0; i < 500; i++) {
        const rates = { USD: 80 + i % 19, EUR: 92 + i % 13, CNY: 11.35, RUB: 1, GBP: 115.29, KZT: 0.19 };
        const amount = (10000 + i) / 100;
        const rate = quote(from, to, rates).rate;
        const old = Number(rate.toPrecision(12));
        const credit = roundMoney(convert(amount, from, to, rates));
        const sent = Math.ceil(convert(amount, to, from, rates) * 100 - 1e-6) / 100;
        const manual = 1.234567 + i / 100;
        for (const [debit, received, fx] of [
          [amount, credit, rate], [amount, credit, old], [sent, amount, old],
          [amount, roundMoney(from === "RUB" ? amount / manual : amount * manual), manual]
        ]) {
          if (!consistentTransfer(debit, received, from, to, fx, fx))
            throw Error(JSON.stringify({ from, to, debit, received, fx }));
          checked++;
        }
      }
    }
  }
  expect(checked).toBe(60000);
});
