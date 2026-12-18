import { describe, expect, it } from "vitest";
import { mergeBooks } from "@/lib/sync/merge";
import { subscriptionHistory } from "@/lib/subscriptions/history";
import { summarizeSubscriptions } from "@/lib/subscriptions";
import { favoriteKey } from "@/lib/transactions/favorites";
import { buildRealizedTaxReport } from "@/services/InvestmentTaxReportService";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

const book = (id: string, quantity: number, legacy = false) => ({
  currency: "RUB",
  accounts: [{ id: "card", currency: "RUB", balance: 10000 - quantity * 300 }],
  investments: {
    portfolio: quantity
      ? [
          {
            ticker: "SBER",
            quantity,
            averageBuyPrice: 300,
            currentPrice: 310,
            lots: [{ date: "2026-03-15", price: 300, quantity, ...(legacy ? {} : { tradeId: id }) }]
          }
        ]
      : [],
    purchaseDebits: quantity
      ? [{ id, ticker: "SBER", accountId: "card", amount: 300 * quantity }]
      : [],
    watchlist: []
  }
});

describe("independent trades on two devices", () => {
  it.each([
    [2, 3, false],
    [3, 2, false],
    [2, 2, false],
    [2, 3, true],
    [2, 2, true]
  ] as const)("reconciles shares and cash (%i, %i, legacy=%s)", (a, b, legacy) => {
    const start = book("base", 0);
    const mine = book("phone", a, legacy);
    const remote = book("pc", b, legacy);
    const merged = mergeBooks(start, mine, remote);
    expect(merged.conflicts).toEqual([]);
    expect(merged.state).toMatchObject({
      accounts: [{ balance: 10000 - (a + b) * 300 }],
      investments: {
        portfolio: [{ quantity: a + b, currentValue: (a + b) * 310, averageBuyPrice: 300 }]
      }
    });
    const replay = mergeBooks(remote, merged.state, merged.state);
    expect(replay.state).toMatchObject({ investments: { portfolio: [{ quantity: a + b }] } });
  });
  it("counts an identical retried trade once", () => {
    const bought = book("same", 3);
    const { state } = mergeBooks(book("base", 0), bought, bought);
    expect(state).toMatchObject({
      accounts: [{ balance: 9100 }],
      investments: { portfolio: [{ quantity: 3 }] }
    });
  });
  it("two offline clients generate the same key for the same monthly debt", async () => {
    const store = new MemoryStorageAdapter();
    const api = new LocalApiClient(store);
    const account = await api.post("/accounts", { name: "Деньги", balance: "10000" });
    const category = (await api.get("/categories")).categories.find((c) => c.kind === "EXPENSE")!;
    const debt = await api.post("/debts", {
      name: "Кредит",
      kind: "LOAN",
      balance: "50000",
      minPayment: "1000",
      dueDay: "1",
      autoPay: "true",
      paymentAccountId: account.id,
      paymentCategoryId: category.id
    });
    const snapshot = await api.get("/backup");
    async function offline() {
      const device = new LocalApiClient(new MemoryStorageAdapter());
      await device.post("/backup", { backup: snapshot });
      await device.post("/debts/auto-pay", {});
      return (await device.get("/transactions?period=all")).transactions.find(
        (t) => t.liabilityId === debt.id
      );
    }
    const a = await offline(),
      b = await offline();
    expect(a?.autoPaid).toBe(true);
    expect(a?.id).toBe(b?.id);
  });
});

it("counts only paid subscription charges in the base currency", () => {
  const charges = ["2026-01-20", "2026-02-20", "2026-03-20"].map((date) => ({
    date,
    type: "EXPENSE",
    description: "Pro",
    recurringId: "s",
    amount: 10,
    baseAmount: 900
  }));
  expect(subscriptionHistory({ id: "s", description: "Pro" }, charges, "2026-03-15")).toMatchObject(
    { paidYear: 1800, charges: 2 }
  );
  const template = { isActive: true, type: "EXPENSE", frequency: "YEARLY", amount: 1000 };
  expect(
    summarizeSubscriptions([template as Parameters<typeof summarizeSubscriptions>[0][number]])
      .totalAnnual
  ).toBe(1000);
});
it("never groups roubles and dollars as the same quick charge", () => {
  const item = { type: "EXPENSE", description: "Кофе", categoryId: "food", amount: 500 };
  expect(favoriteKey({ ...item, currency: "USD" })).not.toBe(
    favoriteKey({ ...item, currency: "RUB" })
  );
});
it("uses the gross dividend for tax, even when the broker paid net", () => {
  const report = buildRealizedTaxReport([
    {
      type: "DIVIDEND",
      amount: 870,
      grossAmount: 1000,
      quantity: 0,
      buyPrice: 0,
      sellPrice: 0,
      fee: 0,
      date: "2026-01-01"
    }
  ]);
  expect(report.totalTax).toBe(130);
});
