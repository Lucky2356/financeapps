import { todayDay } from "@/lib/transactions/date";
import { mergeBooks } from "@/lib/sync/merge";
import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { localStateSchema } from "@/lib/api/local/schemas";

const client = () => new LocalApiClient(new MemoryStorageAdapter());
const snapshot = async (api: LocalApiClient) => localStateSchema.parse(await api.get("/backup"));
const account = async (api: LocalApiClient) =>
  (await api.post("/accounts", { name: "Карта", balance: 10000, type: "DEBIT_CARD" })).id;
const buy = (api: LocalApiClient, date: string, price: number, extra = {}) =>
  api.post("/investments", {
    action: "purchase",
    ticker: "SBER",
    expectedQuantity: 0,
    lots: JSON.stringify([{ date, quantity: 10, price }]),
    ...extra
  });
const sale = (
  api: LocalApiClient,
  accountId: string,
  date: string,
  sellPrice: number,
  extra = {}
) =>
  api.post("/investments/events", {
    type: "SELL",
    ticker: "SBER",
    quantity: 10,
    accountId,
    date,
    sellPrice,
    ...extra
  });

it.each(["manual", "legacy", "modern"])(
  "halts two full exits of the same %s position in both directions",
  async (mode) => {
    const a = client(),
      b = client(),
      id = await account(a);
    if (mode === "modern") await buy(a, "2024-01-01", 100);
    else
      await a.post("/investments", {
        ticker: "SBER",
        quantity: 10,
        averageBuyPrice: 100,
        ...(mode === "legacy"
          ? { lots: JSON.stringify([{ date: "2024-01-01", quantity: 10, price: 100 }]) }
          : {})
      });
    await b.post("/backup", { backup: await a.get("/backup") });
    await sale(a, id, "2025-05-01", 150);
    await sale(b, id, "2025-05-02", 160);
    const x = await a.get("/backup"),
      y = await b.get("/backup");
    for (const [left, right] of [
      [x, y],
      [y, x]
    ]) {
      expect(() =>
        mergeBooks(null, { ...localStateSchema.parse(left) }, { ...localStateSchema.parse(right) })
      ).toThrow(/приостановлено/);
    }
    for (const [api, backup, cash] of [
      [a, y, 11500],
      [b, x, 11600]
    ] as const) {
      await expect(api.post("/backup/merge", { backup })).rejects.toThrow(/приостановлено/);
      const book = await snapshot(api);
      expect(book.accounts[0].balance).toBe(cash);
      expect(book.realizedInvestmentEvents).toHaveLength(1);
      expect(book.transactions).toHaveLength(1);
    }
    await a.post("/backup/merge", { backup: x });
    expect((await snapshot(a)).accounts[0].balance).toBe(11500);
  }
);

it.each(["2099-01-01", "2025-02-29"])(
  "invalid purchase date %s must leave both cash and holdings intact",
  async (date) => {
    const api = client(),
      id = await account(api);
    await expect(
      buy(api, date, 100, {
        debitAccount: id,
        expectedBalance: 10000,
        confirmedCost: 1000,
        confirmTicker: "SBER"
      })
    ).rejects.toThrow(/дату/);
    const book = await snapshot(api);
    expect(book.accounts[0].balance).toBe(10000);
    expect(book.investments.portfolio).toHaveLength(0);
  }
);

it.each([0, 170])(
  "a backdated purchase replays FIFO without reposting cash, manual cost %i",
  async (buyPrice) => {
    const api = client(),
      id = await account(api);
    await buy(api, "2025-02-01", 200);
    const event = await sale(api, id, "2025-05-01", 300, { buyPrice });
    await buy(api, "2025-01-01", 100);
    const book = await snapshot(api);
    expect(book.realizedInvestmentEvents[0].buyPrice).toBe(buyPrice || 100);
    expect(book.accounts[0].balance).toBe(13000);
    expect(book.transactions).toHaveLength(1);
    expect(book.investments.portfolio[0]).toMatchObject({ quantity: 10, averageBuyPrice: 200 });
    await api.delete(`/investments/events?id=${event.id}`);
    const undone = await snapshot(api);
    expect(undone.accounts[0].balance).toBe(10000);
    expect(undone.investments.portfolio[0]).toMatchObject({ quantity: 20, averageBuyPrice: 150 });
  }
);

it("a sector edit preserves the identity of unchanged purchases", async () => {
  const api = client();
  await buy(api, "2025-02-01", 200);
  const before = (await snapshot(api)).investments.portfolio[0].lots;
  await api.post("/investments", {
    ticker: "SBER",
    sector: "Банки",
    lots: JSON.stringify([{ date: "2025-02-01", price: 200, quantity: 10 }])
  });
  expect((await snapshot(api)).investments.portfolio[0].lots).toEqual(before);
});

it("offline: a shared expense and an equal local income keep the correct net balance", async () => {
  const a = client(),
    b = client(),
    id = await account(a);
  await a.post("/recurring", {
    amount: 5000,
    type: "EXPENSE",
    accountId: id,
    categoryId: "cat-food",
    frequency: "MONTHLY",
    isActive: "true",
    nextDate: todayDay()
  });
  const base = await snapshot(a);
  await b.post("/backup", { backup: structuredClone(base) });
  for (const app of [a, b]) await app.post("/recurring/materialize-all", {});
  await a.post("/transactions", {
    amount: 5000,
    type: "INCOME",
    accountId: id,
    categoryId: "cat-salary",
    date: todayDay()
  });
  const x = await snapshot(a),
    y = await snapshot(b);
  expect(x.accounts[0].balance).toBe(10000);
  expect(y.accounts[0].balance).toBe(5000);
  for (const [left, right] of [
    [x, y],
    [y, x]
  ]) {
    const merged = mergeBooks({ ...base }, { ...left }, { ...right }).state;
    expect(merged.transactions).toHaveLength(2);
    expect(merged.accounts).toMatchObject([{ balance: 10000 }]);
  }
});

it("proceeds of a sale cannot be made half of a transfer", async () => {
  const api = client(),
    id = await account(api);
  const second = await api.post("/accounts", {
    name: "Другая",
    type: "DEBIT_CARD",
    balance: 10000
  });
  await buy(api, "2025-01-01", 100);
  await sale(api, id, "2025-05-01", 150);
  const incomeId = (await snapshot(api)).transactions[0].id;
  const expense = await api.post("/transactions", {
    amount: 1500,
    type: "EXPENSE",
    categoryId: "cat-food",
    accountId: second.id,
    date: "2025-05-01"
  });
  expect.soft((await api.get("/transfer-pairs")).pairs).toHaveLength(0);
  await expect(
    api.post("/transactions", { action: "linkTransfer", incomeId, expenseId: expense.id })
  ).rejects.toThrow();
});
