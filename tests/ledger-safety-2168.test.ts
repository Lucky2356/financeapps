import { expect, it, vi } from "vitest";
import { makeRowAmount } from "@/components/transactions/transaction-manager/helpers";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { autoPayDebts, payDebt, upsertLiability } from "@/lib/api/local/debts";
import { upsertAccount } from "@/lib/api/local/ledger";
import { createInitialState } from "@/lib/api/local/state";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { displayDescription } from "@/lib/transactions/transfers";

async function book(balance = 10000, currency = "RUB") {
  const storage = new MemoryStorageAdapter();
  const api = new LocalApiClient(storage);
  const a = await api.post("/accounts", { name: "Карта", balance, currency });
  const b = await api.post("/accounts", { name: "Запас", balance: 50000, currency: "RUB" });
  const expense = { type: "EXPENSE", amount: "250", accountId: a.id, categoryId: "cat-food" };
  const page = () => api.get("/transactions?period=all");
  return { api, storage, a, b, expense, page };
}

it("does not resurrect a deleted operation or debit it again", async () => {
  const { api, expense, page } = await book();
  await api.post("/transactions", expense);
  const { id } = (await page()).transactions[0];
  await api.delete(`/transactions?id=${id}`);
  await expect(api.put("/transactions", { ...expense, id })).rejects.toThrow(/изменились/);
  expect((await page()).transactions).toHaveLength(0);
  expect((await page()).accounts[0].balance).toBe(10000);
});

it("rejects a stale edit even if the operation still exists", async () => {
  const { api, expense, page } = await book();
  await api.post("/transactions", expense);
  const tx = (await page()).transactions[0];
  await api.put("/transactions", {
    ...expense,
    id: tx.id,
    expectedUpdatedAt: tx.updatedAt ?? "",
    amount: "200"
  });
  await expect(
    api.put("/transactions", { ...expense, id: tx.id, expectedUpdatedAt: "old" })
  ).rejects.toThrow();
  expect((await page()).accounts[0].balance).toBe(9800);
});

it("a stale reconciliation, edit or archive cannot overwrite a new posting", async () => {
  const { api, a, b, expense, page } = await book();
  await api.post("/transactions", expense);
  const form = { id: a.id, expectedBalance: 10000, balance: "8000" };
  await expect(api.post("/accounts", { ...form, action: "reconcile" })).rejects.toThrow();
  await expect(api.put("/accounts", form)).rejects.toThrow();
  await expect(
    api.post("/accounts", { ...form, action: "archive", destination: b.id })
  ).rejects.toThrow();
  expect((await page()).accounts.map((row) => row.balance)).toEqual([9750, 50000]);
  expect((await page()).transactions).toHaveLength(1);
});

it.each([100, -100])("archives a USD balance of %s exactly once", async (balance) => {
  const { api, storage, a, b } = await book(balance, "USD");
  const request = { action: "archive", id: a.id, expectedBalance: balance, destination: b.id };
  await api.post("/accounts", request);
  await expect(api.post("/accounts", request)).rejects.toThrow();
  const page = await new LocalApiClient(storage).get("/transactions?period=all");
  expect(page.accounts.map((row) => row.balance)).toEqual([50000 + balance * 90]);
  expect(page.transactions).toHaveLength(2);
  expect(page.totals).toEqual({ income: 0, expense: 0 });
  const leg = page.transactions.find((row) => row.account.id === a.id)!;
  expect(makeRowAmount(page.accounts, "RUB")(leg)).toContain("$");
  expect(displayDescription(leg.description)).not.toContain("[transfer:");
});

it("a failed archive save cannot leave a transfer to be repeated", async () => {
  const { api, storage, a, b, page } = await book();
  vi.spyOn(storage, "setItem").mockRejectedValueOnce(new Error("storage full"));
  await expect(
    api.post("/accounts", {
      action: "archive",
      id: a.id,
      expectedBalance: a.balance,
      destination: b.id
    })
  ).rejects.toThrow();
  expect((await page()).transactions).toHaveLength(0);
  expect((await page()).accounts.map((row) => row.balance)).toEqual([10000, 50000]);
});

it("matches exact receipt amounts but uses only the base currency for ranges", async () => {
  const { api, expense } = await book(10000, "USD");
  await api.post("/transactions", {
    ...expense,
    entryCurrency: "EUR",
    amount: "80",
    fxRate: "1.25"
  });
  const search = (q: string) => api.get(`/transactions?period=all&q=${encodeURIComponent(q)}`);
  for (const q of ["80", "100", "9000", ">8000", "8000-9100"])
    expect((await search(q)).totals?.expense).toBe(9000);
  for (const q of ["<200", "50-150"]) expect((await search(q)).transactions).toHaveLength(0);
});

it("rounds the posted amount before debiting and reversing it", async () => {
  const { api, expense, page } = await book();
  await api.post("/transactions", { ...expense, amount: "1.005" });
  const data = await page();
  expect(data.totals?.expense).toBe(1.01);
  expect(data.accounts[0].balance).toBe(9998.99);
  await api.delete(`/transactions?id=${data.transactions[0].id}`);
  expect((await page()).accounts[0].balance).toBe(10000);
});

it("prevents a second payment from an old form or a changed FX debit", async () => {
  const { api, a } = await book();
  const debt = await api.post("/debts", {
    name: "Долг",
    currency: "USD",
    balance: 100,
    minPayment: 10
  });
  const payment = {
    id: debt.id,
    amount: "10",
    accountId: a.id,
    expectedBalance: 100,
    expectedSpent: 900
  };
  await expect(api.post("/debts/pay", { ...payment, expectedSpent: 850 })).rejects.toThrow();
  await api.post("/debts/pay", payment);
  await expect(api.post("/debts/pay", payment)).rejects.toThrow();
  expect((await api.get("/accounts")).accounts[0].balance).toBe(9100);
  expect((await api.get("/debts")).liabilities[0].balance).toBe(90);
});

it("a payment already booked for this month blocks a duplicate automatic debit", () => {
  const state = createInitialState();
  const a = upsertAccount(state, { balance: 1000 }, "POST");
  const debt = upsertLiability(
    state,
    { name: "Долг", balance: 500, minPayment: 100, dueDay: 1, autoPay: "true" },
    "POST"
  );
  payDebt(state, { id: debt.id, accountId: a.id, amount: 100 });
  state.liabilities = state.liabilities.map((item) => ({ ...item, lastPaidMonth: undefined }));
  expect(autoPayDebts(state).posted).toBe(0);
  expect(state.accounts[0].balance).toBe(900);
});

it("reimport matches the cents actually posted and ignores sub-cent dust", async () => {
  const { api, page } = await book();
  const csv = {
    dateColumn: "date",
    amountColumn: "amount",
    accountColumn: "account",
    rows: JSON.stringify([
      { date: "2025-01-03", amount: "-1234.5678", account: "Карта" },
      { date: "2025-01-04", amount: "-0.001", account: "Карта" }
    ])
  };
  expect((await api.post("/import", csv)).imported).toBe(1);
  expect((await api.post("/import", csv)).imported).toBe(0);
  expect((await page()).accounts[0].balance).toBe(8765.43);
});
