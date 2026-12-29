import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { deleteRows } from "@/lib/api/local/bulk";
import { depositToGoal, upsertGoal, withdrawFromGoal } from "@/lib/api/local/goals";
import { createInitialState } from "@/lib/api/local/state";
import {
  createSplit,
  createTransfer,
  linkTransfer,
  upsertAccount,
  upsertTransaction
} from "@/lib/api/local/ledger";

const date = "2026-03-16";

function fixture(fromCurrency = "RUB") {
  const state = createInitialState();
  state.currencyRates = { ...state.currencyRates, USD: 90, EUR: 100 };
  const from = upsertAccount(state, { name: "A", balance: "1000", currency: fromCurrency }, "POST");
  const to = upsertAccount(state, { name: "B", balance: "0", currency: "USD" }, "POST");
  const edit = (id: string, amount: string) => {
    const row = state.transactions.find((t) => t.id === id)!;
    upsertTransaction(
      state,
      { id, type: row.type, amount, date, categoryId: row.category.id, accountId: row.account.id },
      "PUT"
    );
  };
  return { state, from, to, edit };
}

it.each(["RUB", "EUR"])(
  "edits a small %s to USD transfer at its original quote despite rounding and rate changes",
  (currency) => {
    const { state, from, to, edit } = fixture(currency);
    const rows = createTransfer(state, {
      fromAccountId: from.id,
      toAccountId: to.id,
      date,
      amount: "1"
    }).transactions;
    state.currencyRates.USD = 120;
    edit(rows[0].id, "90");
    expect(state.accounts.find((a) => a.id === to.id)?.balance).toBe(currency === "RUB" ? 1 : 100);
    edit(rows[1].id, "2");
    expect(state.accounts.find((a) => a.id === from.id)?.balance).toBe(
      currency === "RUB" ? 820 : 998.2
    );
  }
);

it("drops the old receipt amount on the matching leg only when its sum changes", () => {
  const { state, from, to, edit } = fixture("USD");
  const create = (type: string, accountId: string) =>
    upsertTransaction(
      state,
      {
        date,
        type,
        accountId,
        categoryId: state.categories.find((c) => c.kind === type)!.id,
        amount: "9500",
        entryCurrency: "RUB",
        fxRate: "95"
      },
      "POST"
    );
  const out = create("EXPENSE", from.id);
  const into = create("INCOME", to.id);
  linkTransfer(state, { expenseId: out.id, incomeId: into.id });
  edit(out.id, "100");
  expect(state.transactions.every((t) => t.original?.amount === 9500)).toBe(true);
  edit(out.id, "200");
  expect(state.transactions.map((t) => t.amount)).toEqual([200, 200]);
  expect(state.transactions.every((t) => !t.original)).toBe(true);
});

async function deletedTransfer() {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  await api.post("/accounts", { name: "A", type: "DEBIT_CARD", currency: "USD", balance: "100" });
  await api.post("/accounts", { name: "B", type: "DEBIT_CARD", currency: "EUR", balance: "0" });
  const [a, b] = (await api.get("/accounts")).accounts;
  await api.post("/transactions", {
    action: "transfer",
    fromAccountId: a.id,
    toAccountId: b.id,
    date,
    amount: "10",
    fxRate: "0.9"
  });
  const [leg] = (await api.get("/transactions?period=all")).transactions;
  await api.delete(`/transactions?id=${leg.id}`);
  const { entries } = await api.get("/trash");
  return { api, entries };
}

it("reports each deleted leg in account units and restores both exactly once", async () => {
  const { api, entries } = await deletedTransfer();
  expect(entries.map((e) => e.currency).sort()).toEqual(["EUR", "USD"]);
  expect(entries.some((e) => e.title.includes("[transfer:"))).toBe(false);
  await api.post("/trash", { action: "restore", ids: [entries[0].id] });
  expect((await api.get("/accounts")).accounts.map((a) => a.balance)).toEqual([90, 9]);
  expect((await api.get("/trash")).entries).toEqual([]);
});

it("refuses a one-sided transfer after its other half was purged", async () => {
  const { api, entries } = await deletedTransfer();
  await api.post("/trash", { action: "purge", ids: [entries[0].id] });
  const result = await api.post("/trash", { action: "restore", ids: [entries[1].id] });
  expect(result.restored).toBe(0);
  expect(result.failed).toHaveLength(1);
  expect((await api.get("/accounts")).accounts.map((a) => a.balance)).toEqual([100, 0]);
  expect((await api.get("/trash")).entries).toHaveLength(1);
});

it("tracks the complete receipt through conversion and grouped deletion", () => {
  const { state, from } = fixture();
  const parts = state.categories
    .filter((c) => c.kind === "EXPENSE")
    .slice(0, 3)
    .map((c) => ({ categoryId: c.id, amount: "1.01" }));
  const rows = createSplit(state, {
    type: "EXPENSE",
    date,
    accountId: from.id,
    entryCurrency: "EUR",
    fxRate: "100.50",
    parts: JSON.stringify(parts)
  });
  // €3.03 × 100.50 = ₽304.515 -> ₽304.52, even though each part rounds to ₽101.51.
  expect(state.accounts.find((a) => a.id === from.id)?.balance).toBe(695.48);
  deleteRows(state, { selected: [rows[0].id], confirmed: rows.map((r) => r.id) });
  expect(state.accounts.find((a) => a.id === from.id)?.balance).toBe(1000);
  expect(state.transactions).toHaveLength(0);
});

it("moves USD to a RUB goal and back without counting an income or expense", () => {
  const { state, from } = fixture("USD");
  const goal = upsertGoal(
    state,
    { targetAmount: "10000", title: "A", linkedAccountId: from.id, deadline: "2030-01-01" },
    "POST"
  );
  expect(depositToGoal(state, { goalId: goal.id, amount: "1.25" }).currentAmount).toBe(112.5);
  expect(state.accounts.find((a) => a.id === from.id)?.balance).toBe(998.75);
  expect(withdrawFromGoal(state, { goalId: goal.id, amount: "112.50" }).currentAmount).toBe(0);
  expect(state.accounts.find((a) => a.id === from.id)?.balance).toBe(1000);
  expect(state.transactions).toHaveLength(0);
});

it("does not turn a pasted description into an invisible third leg", () => {
  const { state, from, to } = fixture();
  const transfer = createTransfer(state, {
    fromAccountId: from.id,
    toAccountId: to.id,
    date,
    amount: "90"
  });
  const row = upsertTransaction(
    state,
    {
      type: "EXPENSE",
      accountId: from.id,
      amount: "15",
      date,
      categoryId: state.categories.find((c) => c.kind === "EXPENSE")!.id,
      description: "Taxi [transfer:" + transfer.transferId + "]"
    },
    "POST"
  );
  expect(row.description).toBe("Taxi");
  deleteRows(state, { selected: [row.id], confirmed: [row.id] });
  expect(state.transactions).toHaveLength(2);
  expect(state.accounts.find((a) => a.id === from.id)?.balance).toBe(910);
});
