import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { mergeBooks } from "@/lib/sync/merge";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";

const client = () => new LocalApiClient(new MemoryStorageAdapter());
async function setup() {
  const a = client(),
    b = client();
  const { id } = await a.post("/accounts", { name: "Карта", balance: 10000 });
  const { id: destination } = await a.post("/accounts", { name: "Запас", balance: 0 });
  const expense = {
    accountId: id,
    categoryId: "cat-food",
    type: "EXPENSE",
    date: "2026-01-03",
    amount: 1000
  };
  const old = await a.post("/transactions", expense);
  const base = await a.get("/backup");
  await b.post("/backup", { backup: structuredClone(base) });
  const archive = (api: LocalApiClient) =>
    api.post("/accounts", { action: "archive", id, expectedBalance: 9000, destination });
  return { a, b, id, destination, expense, old, base, archive };
}

for (const action of ["archive", "reconcile", "manual"]) {
  it.each(["edit", "delete", "move", "debit", "manual"])(
    "%s vs " + action + " keeps the originals on retry",
    async (mode) => {
      const { a, b, base, old, id, destination, expense, archive } = await setup();
      if (mode === "delete") await a.delete(`/transactions?id=${old.id}`);
      else if (mode === "debit")
        await a.post("/investments", {
          ticker: "SBER",
          action: "purchase",
          expectedQuantity: 0,
          lots: JSON.stringify([{ date: "2026-02-01", quantity: 10, price: 100 }]),
          debitAccount: id,
          expectedBalance: 9000,
          confirmTicker: "SBER",
          confirmedCost: 1000
        });
      else if (mode === "manual") await a.put("/accounts", { id, balance: 7000 });
      else
        await a.put("/transactions", {
          ...expense,
          id: old.id,
          ...(mode === "move" ? { accountId: destination } : { amount: 2000 })
        });
      if (action === "archive") await archive(b);
      else if (action === "manual") await b.put("/accounts", { id, balance: 8500 });
      else
        await b.post("/accounts", {
          action: "reconcile",
          id,
          expectedBalance: 9000,
          balance: 8500
        });
      const left = await a.get("/backup"),
        right = await b.get("/backup");
      const saved = structuredClone([base, left, right]);
      for (const [x, y] of [
        [left, right],
        [right, left]
      ]) {
        for (let retry = 0; retry < 2; retry++)
          expect(() => mergeBooks(base, x, y)).toThrow(MergeBlockedError);
        expect(() => mergeBooks(base, x, x)).not.toThrow();
      }
      expect([base, left, right]).toEqual(saved);
    }
  );
}

it.each(["single", "bulk", "move", "balance", "import"])(
  "archived account cannot be changed through %s",
  async (mode) => {
    const { a, id, destination, old, expense } = await setup();
    if (mode === "import")
      await a.post("/import", {
        dateColumn: "date",
        amountColumn: "amount",
        accountColumn: "account",
        rows: JSON.stringify([{ date: "2026-01-04", amount: "-200", account: "Карта" }])
      });
    await a.post("/accounts", {
      action: "archive",
      id,
      destination,
      expectedBalance: mode === "import" ? 8800 : 9000
    });
    const before = await a.get("/backup");
    const change = () => {
      if (mode === "balance") return a.put("/accounts", { id, balance: 100 });
      if (mode === "move")
        return a.put("/transactions", { ...expense, id: old.id, accountId: destination });
      if (mode === "bulk")
        return a.post("/transactions/delete", { selected: [old.id], confirmed: [old.id] });
      if (mode === "import") return a.post("/import/undo", {});
      return a.delete(`/transactions?id=${old.id}`);
    };
    await expect(change()).rejects.toThrow(/архив/i);
    const after = await a.get("/backup");
    expect(after.accounts).toEqual(before.accounts);
    expect(after.transactions).toEqual(before.transactions);
  }
);

it("does not copy an archive transfer onto the still active original in a backup merge", async () => {
  const { a, b, archive } = await setup();
  await archive(b);
  const left = await a.get("/backup"),
    right = await b.get("/backup");
  await expect(a.post("/backup/merge", { backup: right })).rejects.toThrow(MergeBlockedError);
  await expect(b.post("/backup/merge", { backup: left })).rejects.toThrow(MergeBlockedError);
  expect((await a.get("/backup")).accounts).toEqual(left.accounts);
  expect((await b.get("/backup")).accounts).toEqual(right.accounts);
});

it("a reversed debit is a movement, even when its id is unchanged", () => {
  const payment = { id: "p", accountId: "c", amount: 1000 };
  const base = {
    accounts: [{ id: "c", balance: 9000 }],
    investments: { purchaseDebits: [payment] }
  };
  const reversed = {
    accounts: [{ id: "c", balance: 10000 }],
    investments: { purchaseDebits: [{ ...payment, reversedOn: "2026-01-03" }] }
  };
  const closed = { ...base, accounts: [{ id: "c", balance: 9000, isArchived: true }] };
  expect(() => mergeBooks(base, closed, reversed)).toThrow(MergeBlockedError);
  expect(() => mergeBooks(null, base, reversed)).toThrow(MergeBlockedError);
  expect(mergeBooks(base, base, reversed).state.accounts).toEqual(reversed.accounts);
  expect(mergeBooks(base, reversed, reversed).state.accounts).toEqual(reversed.accounts);
});

it("preserves an archive with a description edit and a new expense on the receiving account", async () => {
  const { a, b, archive, base, old, expense, destination } = await setup();
  await archive(b);
  await a.put("/transactions", { ...expense, id: old.id, description: "Обед" });
  await a.post("/transactions", { ...expense, accountId: destination, amount: 200 });
  const mine = await a.get("/backup"),
    theirs = await b.get("/backup");
  for (const [x, y] of [
    [mine, theirs],
    [theirs, mine]
  ]) {
    const report = mergeBooks(base, x, y);
    expect(report.state.accounts).toMatchObject([
      { balance: 0, isArchived: true },
      { balance: 8800 }
    ]);
    expect(mergeBooks(base, y, report.state).state.accounts).toEqual(report.state.accounts);
  }
});

it("choosing an account name after a merge cannot undo another expense", async () => {
  const { a, b, base, id, expense } = await setup();
  await a.put("/accounts", { id, name: "Основная" });
  await b.post("/transactions", { ...expense, amount: 200 });
  const report = mergeBooks(base, await a.get("/backup"), await b.get("/backup"));
  const conflict = report.conflicts.find((c) => c.collection === "accounts");
  const app = client();
  await app.post("/backup", { backup: report.state });
  await app.post("/transactions", { ...expense, amount: 300 });
  if (conflict)
    await app.post("/sync/resolve", { collection: "accounts", key: id, row: conflict.mine });
  expect((await app.get("/accounts")).accounts.find((row) => row.id === id)).toMatchObject({
    name: "Основная",
    balance: 8500
  });
});

it("first sync counts two independent equal expenses once each, including on retry", async () => {
  const { a, b, expense } = await setup();
  for (const device of [a, b]) await device.post("/transactions", { ...expense, amount: 250 });
  const left = await a.get("/backup"),
    right = await b.get("/backup");
  const report = mergeBooks(null, left, right);
  expect(report.state.transactions).toHaveLength(3);
  expect(report.state.accounts).toMatchObject([{ balance: 8500 }, { balance: 0 }]);
  expect(mergeBooks(null, left, report.state).state.accounts).toMatchObject([
    { balance: 8500 },
    { balance: 0 }
  ]);
});
it("keeps an archive transfer closed when a later rename wins", async () => {
  const { a, b, id, base, archive } = await setup();
  await archive(a);
  await b.put("/accounts", { id, name: "Личная" });
  const left = await a.get("/backup"),
    right = await b.get("/backup");
  for (const [x, y] of [
    [left, right],
    [right, left]
  ]) {
    const report = mergeBooks(base, x, y);
    expect(report.state.accounts).toMatchObject([
      { balance: 0, isArchived: true, name: "Личная" },
      { balance: 9000 }
    ]);
  }
});
it("pauses when the same purchase has two different amounts in backups", async () => {
  const { a, b, expense, old } = await setup();
  await b.put("/transactions", { ...expense, id: old.id, amount: 300 });
  const backup = await b.get("/backup");
  await expect(a.post("/backup/merge", { backup })).rejects.toThrow(MergeBlockedError);
  expect((await a.get("/accounts")).accounts[0].balance).toBe(9000);
});

it.each(["partial", "overpayment", "edit", "delete"])(
  "checks loan principal on first sync or concurrent %s",
  async (mode) => {
    const { a, b, id, expense } = await setup();
    const debt = await a.post("/debts", {
      kind: "LOAN",
      name: "Кредит",
      balance: 1800,
      paymentCategoryId: "cat-food"
    });
    const base = await a.get("/backup");
    await b.post("/backup", { backup: base });
    const pay = (app: LocalApiClient) =>
      app.post("/transactions", {
        ...expense,
        accountId: id,
        amount: mode === "overpayment" ? 1200 : 500,
        paymentLink: debt.id
      });
    await pay(a);
    if (mode === "delete") await b.delete(`/debts?id=${debt.id}`);
    else if (mode === "edit")
      await b.put("/debts", { id: debt.id, kind: "LOAN", name: "Кредит", balance: 1500 });
    else await pay(b);
    const mine = await a.get("/backup"),
      theirs = await b.get("/backup");
    for (const [x, y] of [
      [mine, theirs],
      [theirs, mine]
    ]) {
      if (mode === "delete" || mode === "edit") {
        expect(() => mergeBooks(base, x, y)).toThrow(MergeBlockedError);
        continue;
      }
      const out = mergeBooks(null, x, y).state;
      const extra = mode === "overpayment";
      expect(out.accounts).toMatchObject([{ balance: extra ? 6600 : 8000 }, { balance: 0 }]);
      expect(out.liabilities).toMatchObject([{ balance: extra ? 0 : 800 }]);
      const rows = out.transactions as { debtApplied?: number }[];
      expect(rows.reduce((total, t) => total + (t.debtApplied ?? 0), 0)).toBe(extra ? 1800 : 1000);
    }
  }
);

it("first sync keeps the goal and its funding account in agreement", async () => {
  const { a, b, id } = await setup();
  const goal = await a.post("/goals", {
    title: "Поездка",
    targetAmount: 20000,
    currentAmount: 6000,
    deadline: "2035-01-01",
    accountId: id
  });
  const base = await a.get("/backup");
  await b.post("/backup", { backup: base });
  for (const app of [a, b])
    await app.post("/goals", { action: "withdraw", goalId: goal.id, accountId: id, amount: 2000 });
  const result = mergeBooks(null, await a.get("/backup"), await b.get("/backup")).state;
  expect(result.accounts).toMatchObject([{ balance: 7000 }, { balance: 0 }]);
  expect(result.goals).toMatchObject([{ currentAmount: 2000 }]);
});
it("resolving a real rename conflict after a new payment retains available cash", async () => {
  const { a, b, base, id, expense } = await setup();
  await a.put("/accounts", { id, name: "Личная" });
  await b.put("/accounts", { id, name: "Рабочая" });
  const report = mergeBooks(base, await a.get("/backup"), await b.get("/backup"));
  const conflict = report.conflicts.find((c) => c.collection === "accounts")!;
  await b.post("/backup", { backup: report.state });
  await b.post("/transactions", { ...expense, amount: 50 });
  await b.post("/sync/resolve", { collection: "accounts", key: id, row: conflict.mine });
  expect((await b.get("/accounts")).accounts[0]).toMatchObject({ name: "Личная", balance: 8950 });
});
