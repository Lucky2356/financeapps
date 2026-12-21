import { afterEach, expect, it, vi } from "vitest";
import { DebtPayoffService } from "@/services/DebtPayoffService";
import { localStateSchema } from "@/lib/api/local/schemas";
import { interestSchedule } from "@/lib/accounts/interest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { depositOutlook } from "@/lib/accounts/deposits";
import { buildRealizedTaxReport } from "@/services/InvestmentTaxReportService";
const client = () => new LocalApiClient(new MemoryStorageAdapter());
async function twoLots() {
  const api = client();
  await api.post("/investments", {
    ticker: "SBER",
    lots: JSON.stringify([
      { date: "2025-01-10", quantity: 10, price: 100 },
      { date: "2025-04-10", quantity: 10, price: 200 }
    ])
  });
  return api;
}
const sale = (api: LocalApiClient, date: string, quantity = 10, price = 300) =>
  api.post("/investments/events", {
    ticker: "SBER",
    type: "SELL",
    date,
    quantity,
    sellPrice: price
  });
const old = process.env.TZ;
afterEach(() => {
  if (old) process.env.TZ = old;
  else delete process.env.TZ;
  vi.useRealTimers();
});
for (const [zone, legacy] of [
  ["Europe/Moscow", false],
  ["Europe/Moscow", true],
  ["Asia/Vladivostok", false]
] as const) {
  it(
    "only one scheduled transaction after moving to " + zone + (legacy ? " (legacy)" : ""),
    async () => {
      process.env.TZ = "Asia/Vladivostok";
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 0, 20, 12));
      const a = client();
      const acct = await a.post("/accounts", {
        name: "Карта",
        type: "DEBIT_CARD",
        balance: "100000"
      });
      await a.post("/recurring", {
        amount: "5000",
        type: "EXPENSE",
        accountId: acct.id,
        categoryId: "cat-food",
        frequency: "MONTHLY",
        nextDate: "2026-02-01",
        isActive: "true"
      });
      if (legacy) {
        const book = localStateSchema.parse(await a.get("/backup"));
        book.recurringTransactions[0].nextDate = "2026-01-31T14:00:00.000Z";
        await a.post("/backup", { backup: book });
      }
      process.env.TZ = zone;
      vi.setSystemTime(new Date(2026, 1, 1, 12));
      await a.post("/recurring/materialize-all", {});
      const rows = (await a.get("/transactions?period=all")).transactions;
      expect.soft(rows.map((r) => String(r.date).slice(0, 10))).toEqual(["2026-02-01"]);
      expect((await a.get("/accounts")).accounts[0].balance).toBe(95000);
    }
  );
}
it("sale before buying enough", async () => {
  const a = await twoLots();
  await expect(sale(a, "2025-02-01", 15)).rejects.toThrow();
});
it("delete oldest sale", async () => {
  const a = await twoLots(),
    s = await sale(a, "2025-05-01");
  await sale(a, "2025-06-01");
  await a.delete(`/investments/events?id=${s.id}`);
  const t = (await a.get("/investments")).totals!;
  expect([t.invested, t.realized]).toEqual([2000, 2000]);
});
it("same tax years when entering sales in reverse order", async () => {
  const a = await twoLots();
  await sale(a, "2026-02-01");
  await sale(a, "2025-06-01");
  expect(
    buildRealizedTaxReport((await a.get("/investments/events")).events).years.map((r) => [
      r.year,
      r.estimatedTax
    ])
  ).toEqual([
    [2026, 130],
    [2025, 260]
  ]);
});
it("repurchase after full sale then undo", async () => {
  const a = await twoLots();
  const s = await sale(a, "2025-05-01", 20);
  await a.post("/investments", { ticker: "SBER", quantity: 10, averageBuyPrice: 300 });
  await a.delete(`/investments/events?id=${s.id}`);
  const t = (await a.get("/investments")).totals!;
  expect(t.invested).toBe(6000);
});
it("short deposit consistent across forecast", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 2, 1, 12));
  const a = client();
  await a.post("/accounts", {
    name: "Вклад",
    type: "SAVINGS",
    balance: "100000",
    interestRate: "12",
    interestCompounding: "MONTHLY",
    depositEndsOn: "2026-03-16"
  });
  expect(depositOutlook((await a.get("/accounts")).accounts[0])?.untilEnd).toBe(493.15);
  expect((await a.get("/forecast")).plannedIncome30d).toBe(493.15);
});
it("leap year", () => {
  expect(
    depositOutlook(
      { id: "a", name: "a", interestCompounding: "YEARLY", balance: 100000, interestRate: 12 },
      new Date(2027, 2, 1)
    )?.untilEnd
  ).toBe(12000);
});

it("does not round a completed loan up to another month", () => {
  const payoff = new DebtPayoffService();
  expect(payoff.monthsToPayoff(1201.2, 0, 100.1)).toBe(12);
  expect(payoff.monthsToPayoff(10000, 6, 10050)).toBe(1);
  expect(payoff.monthsToPayoff(10000, 6, 10049.99)).toBe(2);
});
it("credits the tail exactly once on maturity", () => {
  const account = {
    id: "a",
    name: "A",
    balance: 100000,
    interestRate: 12,
    depositEndsOn: "2026-04-16"
  };
  const date = new Date(2026, 2, 1);
  expect(interestSchedule(account, date, 45).map((e) => e.amount)).toEqual([1000]);
  expect(interestSchedule(account, date, 46).map((e) => e.amount)).toEqual([1000, 498.08]);
  expect(depositOutlook(account, date)?.untilEnd).toBe(1498.08);
});
it("rejects a future sale without changing the position", async () => {
  const api = await twoLots();
  await expect(sale(api, "2099-01-01")).rejects.toThrow();
  expect((await api.get("/investments")).portfolio[0].quantity).toBe(20);
});
for (const manual of [true, false]) {
  it("blocks ambiguous legacy sales in both merge directions, manual=" + manual, async () => {
    const a = manual ? client() : await twoLots(),
      b = client();
    if (manual)
      await a.post("/investments", { ticker: "SBER", quantity: 20, averageBuyPrice: 100 });
    const account = await a.post("/accounts", {
      type: "DEBIT_CARD",
      balance: 10000,
      name: "Карта"
    });
    const first = await a.get("/backup");
    await b.post("/backup", { backup: structuredClone(first) });
    await b.post("/investments/events", {
      ticker: "SBER",
      type: "SELL",
      date: "2025-05-01",
      quantity: 20,
      sellPrice: 150,
      accountId: account.id
    });
    const second = await b.get("/backup");
    await expect(a.post("/backup/merge", { backup: second })).rejects.toThrow(/приостановлено/);
    await expect(b.post("/backup/merge", { backup: first })).rejects.toThrow(/приостановлено/);
    for (const [api, expected] of [
      [a, first],
      [b, second]
    ] as const) {
      const result = localStateSchema.parse(await api.get("/backup"));
      expect(result.accounts[0].balance).toBe(localStateSchema.parse(expected).accounts[0].balance);
      expect(result.investments.portfolio).toEqual(
        localStateSchema.parse(expected).investments.portfolio
      );
    }
  });
}
