import { it, expect } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { mergeBooks } from "@/lib/sync/merge";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { localStateSchema } from "@/lib/api/local/schemas";
async function fixture() {
  const store = new MemoryStorageAdapter(),
    api = new LocalApiClient(store);
  const account = await api.post("/accounts", {
    name: "Карта",
    type: "DEBIT_CARD",
    currency: "RUB",
    balance: "10000"
  });
  const category = (await api.get("/categories")).categories.find((c) => c.kind === "EXPENSE")!;
  const debt = await api.post("/debts", {
    name: "Кредит",
    kind: "LOAN",
    balance: "1000",
    minPayment: "100",
    dueDay: "1",
    autoPay: "false",
    paymentAccountId: account.id,
    paymentCategoryId: category.id
  });
  await api.post("/investments", {
    action: "addPosition",
    ticker: "SBER",
    quantity: "10",
    averageBuyPrice: "200",
    lots: JSON.stringify([{ date: "2025-01-01", quantity: 10, price: 200 }])
  });
  const key = (await store.keys()).find((k) => k.endsWith("profile-default"))!;
  const base = structuredClone((await store.getItem<Record<string, unknown>>(key))!);
  async function fork(cb: (app: LocalApiClient) => Promise<unknown>, state = base) {
    const copy = new MemoryStorageAdapter();
    for (const k of await store.keys())
      await copy.setItem(k, structuredClone(k === key ? state : await store.getItem(k)));
    const app = new LocalApiClient(copy);
    await cb(app);
    return structuredClone((await copy.getItem<Record<string, unknown>>(key))!);
  }
  const sell = (app: LocalApiClient, n: number) =>
    app.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      accountId: account.id,
      quantity: n,
      sellPrice: 300
    });
  const buy = (app: LocalApiClient, n: number) =>
    app.post("/investments", {
      ticker: "SBER",
      action: "purchase",
      expectedQuantity: "10",
      lots: JSON.stringify([{ date: "2026-01-15", quantity: n, price: 300 }]),
      debitAccount: account.id,
      expectedBalance: "10000",
      confirmTicker: "SBER",
      confirmedCost: String(n * 300)
    });
  const pay = (app: LocalApiClient, n: number) =>
    app.post("/debts/pay", { id: debt.id, amount: String(n), accountId: account.id });
  return { api, store, account, category, debt, base, fork, sell, buy, pay };
}
it.each([
  [3, 3],
  [2, 3],
  [6, 4]
])("продажи %i и %i не теряются при синхронизации", async (x, y) => {
  const { fork, base, sell } = await fixture();
  const a = await fork((app) => sell(app, x)),
    b = await fork((app) => sell(app, y));
  for (const [mine, theirs] of [
    [a, b],
    [b, a]
  ]) {
    const merged = mergeBooks(base, mine, theirs);
    expect(merged.conflicts.filter((c) => c.collection === "portfolio")).toEqual([]);
    const data = localStateSchema.parse(merged.state);
    expect(data.investments.portfolio[0]?.quantity ?? 0).toBe(10 - x - y);
    expect(data.realizedInvestmentEvents).toHaveLength(2);
    expect(data.accounts[0].balance).toBe(10000 + 300 * (x + y));
    expect(mergeBooks(base, merged.state, merged.state).state).toMatchObject({
      accounts: [{ balance: data.accounts[0].balance }]
    });
  }
});
it("повторная доставка одной продажи и перепродажа сверх остатка", async () => {
  const { fork, base, sell } = await fixture();
  const a = await fork((app) => sell(app, 6)),
    b = await fork((app) => sell(app, 7));
  expect(mergeBooks(base, a, a).state).toMatchObject({
    accounts: [{ balance: 11800 }],
    investments: { portfolio: [{ quantity: 4 }] }
  });
  const untouched = structuredClone([a, b]);
  expect(() => mergeBooks(base, a, b)).toThrow(MergeBlockedError);
  expect([a, b]).toEqual(untouched);
});
it.each([3, 10])("продажа %i одновременно с независимой докупкой", async (n) => {
  const { fork, base, sell, buy } = await fixture();
  const a = await fork((app) => sell(app, n)),
    b = await fork((app) => buy(app, 2));
  for (const [first, second] of [
    [a, b],
    [b, a]
  ]) {
    const result = localStateSchema.parse(mergeBooks(base, first, second).state);
    expect(result.investments.portfolio[0].quantity).toBe(12 - n);
    expect(result.accounts[0].balance).toBe(9400 + 300 * n);
  }
});
it("переплата не удаляет кредит после перезапуска, в расходы входят оба платежа", async () => {
  const { fork, base, pay } = await fixture();
  const a = await fork((app) => pay(app, 800)),
    b = await fork((app) => pay(app, 700));
  for (const [first, second] of [
    [a, b],
    [b, a]
  ]) {
    const { state } = mergeBooks(base, first, second);
    const data = localStateSchema.parse(state);
    expect(data.transactions.reduce((n, t) => n + (t.debtApplied ?? 0), 0)).toBe(1000);
    await fork(async (app) => {
      expect((await app.get("/debts")).liabilities[0].balance).toBe(0);
      expect((await app.get("/accounts")).totalBalance).toBe(8500);
      expect((await app.get("/transactions?period=all")).totals?.expense).toBe(1500);
      for (const row of data.transactions) await app.delete(`/transactions?id=${row.id}`);
      expect((await app.get("/debts")).liabilities[0].balance).toBe(1000);
    }, state);
  }
});
it("при объединении двух книг сверяет идентификаторы покупок и списания", async () => {
  const device = async (name: string, n: number) => {
    const store = new MemoryStorageAdapter(),
      api = new LocalApiClient(store);
    const a = await api.post("/accounts", {
      name,
      type: "DEBIT_CARD",
      currency: "RUB",
      balance: "10000"
    });
    await api.post("/investments", {
      ticker: "SBER",
      action: "purchase",
      expectedQuantity: "0",
      lots: JSON.stringify([
        { date: n === 2 ? "2026-02-01" : "2026-03-01", quantity: n, price: 300 }
      ]),
      debitAccount: a.id,
      expectedBalance: "10000",
      confirmTicker: "SBER",
      confirmedCost: String(n * 300)
    });
    return { api, store };
  };
  const { api, store } = await device("Телефон", 2);
  const second = await device("Ноутбук", 3);
  const backup = await second.api.get("/backup/profiles");
  for (let i = 0; i < 2; i++) {
    await api.post("/backup/merge", { backup });
    const fresh = new LocalApiClient(store);
    const data = await fresh.get("/investments"),
      cash = await fresh.get("/accounts");
    expect(cash.totalBalance).toBe(18500);
    expect(data.portfolio[0].quantity).toBe(5);
    expect(data.purchaseDebits).toHaveLength(2);
  }
});
it("продажа не удаляется массово и после отмены не оставляет отдельный доход в корзине", async () => {
  const { api, sell } = await fixture();
  const ev = await sell(api, 3);
  const row = (await api.get("/transactions?period=all")).transactions[0];
  const confirmed = await api.get(`/transactions/deletion?id=${row.id}`);
  await expect(api.post("/transactions/delete", { selected: [row.id], confirmed })).rejects.toThrow(
    /продаж/
  );
  expect((await api.get("/accounts")).totalBalance).toBe(10900);
  await api.delete(`/investments/events?id=${ev.id}`);
  expect((await api.get("/trash")).entries).toHaveLength(0);
  expect((await api.get("/accounts")).totalBalance).toBe(10000);
  expect((await api.get("/investments")).portfolio[0].quantity).toBe(10);
});
it("при правке счёта нельзя подменить валюту прошлых операций", async () => {
  const { api, account, category } = await fixture();
  await api.post("/transactions", {
    amount: "100",
    type: "EXPENSE",
    date: "2026-10-10",
    accountId: account.id,
    categoryId: category.id
  });
  await expect(
    api.put("/accounts", {
      id: account.id,
      balance: "9900",
      type: "DEBIT_CARD",
      currency: "USD",
      name: "Карта"
    })
  ).rejects.toThrow(/валют/);
  expect((await api.get("/accounts")).totalBalance).toBe(9900);
  expect((await api.get("/transactions?period=all")).dayTotals?.["2026-10-10"]?.expense).toBe(100);
});

it("после полной продажи можно отменить сначала частичную сделку", async () => {
  const { fork, base, sell } = await fixture();
  const a = await fork((app) => sell(app, 6));
  const b = await fork((app) => sell(app, 4));
  const { state } = mergeBooks(base, a, b);
  await fork(async (app) => {
    const { events } = await app.get("/investments/events");
    const first = events.find((e) => !e.soldFrom?.position)!;
    const last = events.find((e) => e.soldFrom?.position)!;
    await app.delete(`/investments/events?id=${first.id}`);
    expect((await app.get("/investments")).portfolio[0].quantity).toBe(first.quantity);
    await app.delete(`/investments/events?id=${last.id}`);
    expect((await app.get("/investments")).portfolio[0].quantity).toBe(10);
    expect((await app.get("/accounts")).totalBalance).toBe(10000);
  }, state);
});

it("при продаже с двух устройств дешёвый лот тратится только один раз", async () => {
  const { fork, base, sell } = await fixture();
  const position = localStateSchema.parse(base).investments.portfolio[0];
  const changed = await fork((app) =>
    app.post("/investments", {
      ticker: position.ticker,
      quantity: "10",
      averageBuyPrice: "200",
      lots: JSON.stringify([
        { date: "2025-01-01", quantity: 3, price: 100 },
        { date: "2025-02-01", quantity: 7, price: 300 }
      ])
    })
  );
  const a = await fork((app) => sell(app, 3), changed);
  const b = await fork((app) => sell(app, 3), changed);
  const data = localStateSchema.parse(mergeBooks(changed, a, b).state);
  expect(data.investments.portfolio[0]).toMatchObject({ quantity: 4, averageBuyPrice: 300 });
  expect(data.realizedInvestmentEvents.map((e) => e.buyPrice).sort()).toEqual([100, 300]);
});
