import { afterEach, expect, it, vi } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { mergeBooks } from "@/lib/sync/merge";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";

afterEach(() => vi.useRealTimers());

async function setup(goal = false) {
  const storage = new MemoryStorageAdapter(),
    a = new LocalApiClient(storage);
  const { id } = await a.post("/accounts", { name: "Карта", type: "DEBIT_CARD", balance: 10000 });
  const second = await a.post("/accounts", { name: "Запас", type: "DEBIT_CARD", balance: 0 });
  const jar = goal
    ? await a.post("/goals", {
        title: "Отпуск",
        targetAmount: 20000,
        currentAmount: 6000,
        deadline: "2035-01-01",
        accountId: id
      })
    : null;
  const expense = { accountId: id, categoryId: "cat-food", type: "EXPENSE", date: "2026-01-01" };
  return { storage, a, id, destination: second.id, jar, expense };
}

it.each([
  "archive",
  "reconcile",
  "csv",
  "withdraw",
  "delete",
  "delete vs withdraw",
  "two purchases",
  "safe withdrawals"
])("two offline clients: %s", async (mode) => {
  const { a, id, destination, jar, expense } = await setup(/withdraw|delete/.test(mode));
  const b = new LocalApiClient(new MemoryStorageAdapter());
  const base = await a.get("/backup");
  await b.post("/backup", { backup: structuredClone(base) });
  for (const client of [a, b]) {
    if (mode === "archive")
      await client.post("/accounts", {
        action: "archive",
        id,
        expectedBalance: 10000,
        destination
      });
    else if (mode === "reconcile")
      await client.post("/accounts", {
        action: "reconcile",
        id,
        balance: 9000,
        expectedBalance: 10000
      });
    else if (mode === "csv")
      await client.post("/import", {
        dateColumn: "date",
        amountColumn: "amount",
        accountColumn: "account",
        rows: JSON.stringify([{ date: "2026-01-03", amount: "-2000", account: "Карта" }])
      });
    else if (jar && (mode === "delete" || (mode === "delete vs withdraw" && client === a)))
      await client.delete(`/goals?id=${jar.id}&accountId=${id}`);
    else if (jar)
      await client.post("/goals", {
        action: "withdraw",
        goalId: jar.id,
        accountId: id,
        amount: mode === "safe withdrawals" ? 2000 : 4000
      });
    else await client.post("/transactions", { ...expense, amount: 1000 });
  }
  const mine = await a.get("/backup"),
    theirs = await b.get("/backup");
  const before = structuredClone([base, mine, theirs]);
  for (const [x, y] of [
    [mine, theirs],
    [theirs, mine]
  ]) {
    const combine = () => mergeBooks(base, x, y);
    if (mode === "two purchases" || mode === "safe withdrawals") {
      const merged = combine().state;
      expect(merged.accounts).toMatchObject([{ balance: 8000 }, { balance: 0 }]);
      if (jar) expect(merged.goals).toMatchObject([{ currentAmount: 2000 }]);
    } else expect(combine).toThrow(MergeBlockedError);
    expect([base, mine, theirs]).toEqual(before);
    expect(() => mergeBooks(base, x, x)).not.toThrow();
  }
});

it("changes the actual balance exactly once when resolving a transaction conflict", async () => {
  const { a, storage, expense } = await setup();
  const old = await a.post("/transactions", { ...expense, amount: 700 });
  const chosen = { ...old, amount: 500 };
  const resolve = (row: unknown) =>
    a.post("/sync/resolve", { collection: "transactions", key: old.id, row });
  await resolve(chosen);
  await resolve(chosen);
  const cash = async () => (await new LocalApiClient(storage).get("/accounts")).accounts[0].balance;
  expect(await cash()).toBe(9500);
  await resolve(null);
  expect(await cash()).toBe(10000);
  await resolve(chosen);
  expect(await cash()).toBe(9500);
});

it("serializes writers sharing a book, including clients with warm caches", async () => {
  const { a, storage, expense } = await setup();
  const b = new LocalApiClient(storage);
  await b.get("/accounts");
  await Promise.all([
    a.post("/transactions", { ...expense, amount: 170 }),
    b.post("/transactions", { ...expense, amount: 230 })
  ]);
  const snapshot = await new LocalApiClient(storage).get("/backup");
  expect(snapshot.transactions).toHaveLength(2);
  expect(snapshot.accounts[0].balance).toBe(9600);
});

it.each(["edited", "paid", "partial"])(
  "plans only the unpaid part of a monthly instalment: %s",
  async (mode) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 1, 1, 14));
    const { a, id, storage, expense } = await setup();
    const d = await a.post("/debts", {
      kind: "LOAN",
      name: "Кредит",
      balance: 30000,
      originalAmount: 30000,
      minPayment: 3000,
      dueDay: 1,
      paymentCategoryId: "cat-food",
      paymentAccountId: id,
      autoPay: "true"
    });
    await a.post("/debts/auto-pay", {});
    const tx = (await a.get("/backup")).transactions[0];
    if (mode === "edited")
      await a.put("/transactions", {
        ...expense,
        id: tx.id,
        date: "2026-02-01",
        amount: 1000,
        paymentLink: d.id
      });
    else
      await a.post("/debts/pay", {
        id: d.id,
        accountId: id,
        amount: mode === "paid" ? 3000 : 1000,
        date: "2026-03-01"
      });
    const restarted = new LocalApiClient(storage);
    const events = (await restarted.get("/forecast")).events.filter((t) =>
      t.id.startsWith("debt-")
    );
    const expected = mode === "paid" ? 3000 : 2000,
      day = mode === "paid" ? "2026-04-01" : mode === "partial" ? "2026-03-01" : "2026-02-01";
    expect(events[0].amount).toBe(expected);
    expect(events[0].date.slice(0, 10)).toBe(day);
    expect((await restarted.get("/recurring")).debtPayments[0]).toMatchObject({
      amount: expected,
      dueDate: day + "T00:00:00.000Z"
    });
    expect((await restarted.post("/debts/auto-pay", {})).posted).toBe(0);
  }
);

it("partial future instalment stays in debt currency until converted for the plan", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 25, 12));
  const { a, id } = await setup();
  await a.post("/fx", { rates: { USD: 95 } });
  const debt = await a.post("/debts", {
    name: "Займ",
    kind: "LOAN",
    currency: "USD",
    balance: 400,
    minPayment: 30,
    dueDay: 31
  });
  for (const [date, amount] of [
    ["2026-12-25", 30],
    ["2027-01-03", 10],
    ["2027-01-12", 5]
  ]) {
    await a.post("/debts/pay", { id: debt.id, amount, accountId: id, date });
  }
  expect((await a.get("/recurring")).debtPayments[0]).toMatchObject({
    amount: 1425,
    dueDate: "2027-01-31T00:00:00.000Z"
  });
  expect(
    (await a.get("/forecast")).events
      .filter((e) => e.id.startsWith("debt-"))
      .slice(0, 2)
      .map((e) => e.amount)
  ).toEqual([1425, 2850]);
});

it("resolving a credit payment reverses both sides and rejects an unrelated id", async () => {
  const { a, expense } = await setup();
  const debt = await a.post("/debts", {
    kind: "LOAN",
    name: "Кредит",
    balance: 18000,
    minPayment: 3000,
    dueDay: 1,
    paymentCategoryId: "cat-food"
  });
  const old = await a.post("/transactions", { ...expense, amount: 1500, paymentLink: debt.id });
  const row = (await a.get("/backup")).transactions[0];
  const change = {
    collection: "transactions",
    key: old.id,
    row: { ...row, amount: 600, debtApplied: 600 }
  };
  await a.post("/sync/resolve", change);
  await expect(
    a.post("/sync/resolve", { ...change, row: { ...row, id: "wrong" } })
  ).rejects.toThrow();
  const after = await a.get("/backup");
  expect(after.accounts[0].balance).toBe(9400);
  expect(after.liabilities[0].balance).toBe(17400);
  expect(after.transactions).toHaveLength(1);
});

it("keeps a repeated CSV line within one statement and rejects a conflicting merge without a baseline", async () => {
  const { a } = await setup();
  const b = new LocalApiClient(new MemoryStorageAdapter());
  await b.post("/backup", { backup: structuredClone(await a.get("/backup")) });
  const coffee = { date: "2026-01-01", account: "Карта", amount: -200 };
  const csv = {
    accountColumn: "account",
    amountColumn: "amount",
    dateColumn: "date",
    rows: JSON.stringify([coffee, coffee])
  };
  for (const client of [a, b]) {
    expect((await client.post("/import", csv)).imported).toBe(2);
    expect((await client.post("/import", csv)).imported).toBe(0);
  }
  const left = await a.get("/backup"),
    right = await b.get("/backup");
  expect(() => mergeBooks(null, left, right)).toThrow(MergeBlockedError);
  await expect(a.post("/backup/merge", { backup: right })).rejects.toThrow(MergeBlockedError);
  expect((await a.get("/accounts")).accounts[0].balance).toBe(9600);
});
