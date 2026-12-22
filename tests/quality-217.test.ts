import { expect, it, vi } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { mergeBooks } from "@/lib/sync/merge";
import { transactionWindow, TX_SORTS } from "@/lib/transactions/sort";

it.each(TX_SORTS)(
  "keeps stable page boundaries for %s including equal dates and prices",
  (sort) => {
    const rows = Array.from({ length: 721 }, (_, i) => ({
      date: `2024-01-0${(i % 7) + 1}`,
      createdAt: i % 4 === 0 ? undefined : String(i % 5),
      amount: i % 3,
      id: i
    }));
    const base = (row: (typeof rows)[number]) => row.amount * (row.id % 2 ? 90 : 1);
    const expected = [...rows].sort((a, b) => {
      const newest =
        b.date.localeCompare(a.date) || (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
      if (sort === "date-asc") return -newest;
      if (sort === "date-desc") return newest;
      return (base(a) - base(b)) * (sort === "amount-asc" ? 1 : -1) || newest;
    });
    for (const end of [20, 200, 220, 740]) {
      const order = transactionWindow<(typeof rows)[number]>(sort, end);
      for (const row of rows) order.add(row, base(row));
      expect(order.page(end - 20, 20)).toEqual(expected.slice(end - 20, end));
    }
  }
);

it("recovers both books after failed writes and merges concurrent expenses exactly once", async () => {
  const storage = new MemoryStorageAdapter();
  const api = new LocalApiClient(storage);
  const { id } = await api.post("/accounts", { name: "Card", balance: 10000, currency: "RUB" });
  const expense = { accountId: id, type: "EXPENSE", categoryId: "cat-food", date: "2024-02-29" };
  const cycles = Number(process.env.RECOVERY_CYCLES ?? 8);
  let base = await api.get("/backup");
  for (let i = 1; i <= cycles; i++) {
    const a = new LocalApiClient(storage);
    const b = new LocalApiClient(new MemoryStorageAdapter());
    await b.post("/backup", { backup: structuredClone(base) });
    vi.spyOn(storage, "setItem").mockRejectedValueOnce(new Error("storage full"));
    await expect(a.post("/transactions", { ...expense, amount: "999" })).rejects.toThrow();
    const restarted = new LocalApiClient(storage);
    expect((await restarted.get("/backup")).transactions).toHaveLength(2 * (i - 1));
    await restarted.post("/transactions", { ...expense, amount: "1.01" });
    await b.post("/transactions", { ...expense, amount: "2.02" });
    const mine = await restarted.get("/backup");
    const theirs = await b.get("/backup");
    const merged = mergeBooks(base, mine, theirs).state;
    expect(mergeBooks(base, theirs, mine).state.accounts).toEqual(merged.accounts);
    await restarted.post("/backup", { backup: JSON.parse(JSON.stringify(merged)) });
    base = await new LocalApiClient(storage).get("/backup");
    expect(base.accounts[0].balance).toBe((1000000 - 303 * i) / 100);
    expect(new Set(base.transactions.map((row) => row.id)).size).toBe(2 * i);
    expect(base.transactions).toHaveLength(2 * i);
  }
}, 90000);

it("reconciles currency transfers, two FIFO lots, fees and a credit to a USD account", async () => {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  const rub = await api.post("/accounts", { name: "Card", balance: 19000, currency: "RUB" });
  const usd = await api.post("/accounts", { name: "Broker", balance: 0, currency: "USD" });
  await api.post("/fx", { rates: { USD: 100 } });
  await api.post("/transactions", {
    action: "transfer",
    fromAccountId: rub.id,
    toAccountId: usd.id,
    amount: 9500,
    fxRate: 95
  });
  await api.post("/investments", {
    action: "addPosition",
    ticker: "SBER",
    lots: JSON.stringify([
      { date: "2023-02-03", quantity: 3, price: 180 },
      { date: "2024-03-05", quantity: 7, price: 225 }
    ])
  });
  const sale = await api.post("/investments/events", {
    ticker: "SBER",
    type: "SELL",
    date: "2025-03-06",
    quantity: 5,
    sellPrice: 300,
    fee: 10,
    accountId: usd.id
  });
  expect(sale.buyPrice).toBe((3 * 180 + 2 * 225) / 5);
  const book = await api.get("/backup");
  expect(book.investments.portfolio[0]).toMatchObject({ quantity: 5, averageBuyPrice: 225 });
  expect(book.accounts.map((a) => a.balance)).toEqual([9500, 100 + (1500 - 10) / 100]);
  expect((await api.get("/transactions?limit=all")).totals).toEqual({ income: 0, expense: 0 });
});

it("shares a cold profile read, drops a failed load and rejects a stale sync result", async () => {
  const storage = new MemoryStorageAdapter();
  const writer = new LocalApiClient(storage);
  await writer.post("/accounts", { name: "Card", balance: 2000, currency: "RUB" });
  const reader = new LocalApiClient(storage);
  const key = "localFinanceState_profile-default";
  const spy = vi.spyOn(storage, "getItem");
  const start = () =>
    Promise.all([
      reader.get("/accounts"),
      reader.get("/transactions"),
      reader.get("/settings"),
      reader.get("/import")
    ]);
  await start();
  expect(spy.mock.calls.filter(([k]) => k === key)).toHaveLength(1);
  reader.forgetCachedState();
  const original = MemoryStorageAdapter.prototype.getItem.bind(storage);
  let reject = true;
  let invalidate = false;
  spy.mockImplementation(async (k) => {
    const current = await original(k);
    if (k === key && reject) {
      reject = false;
      throw new Error("storage unavailable");
    }
    if (k === key && invalidate) {
      invalidate = false;
      await writer.post("/accounts", { name: "Other", balance: 500, currency: "RUB" });
      reader.forgetCachedState();
    }
    return current;
  });
  await expect(reader.get("/accounts")).rejects.toThrow("storage unavailable");
  invalidate = true;
  expect((await reader.get("/accounts")).totalBalance).toBe(2500);
  expect(invalidate).toBe(false);
  reader.forgetCachedState();
  spy.mockImplementation(async (k) => {
    if (k === key) reader.forgetCachedState();
    return original(k);
  });
  await expect(reader.get("/accounts")).rejects.toThrow(/изменились/);
});
