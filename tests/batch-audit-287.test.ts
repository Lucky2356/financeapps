import { describe, expect, it, vi } from "vitest";

import { DEFAULT_PROFILE, profileStateKey } from "@/lib/api/local/profiles";
import { TRASH_SUFFIX } from "@/lib/storage/SyncingStorageAdapter";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { portfolioValueAt } from "@/lib/api/local/investments";

async function setup() {
  const storage = new MemoryStorageAdapter();
  const api = new LocalApiClient(storage);
  const a = await api.post("/accounts", { name: "Карта", balance: "20000" });
  const b = await api.post("/accounts", { name: "Вклад", balance: "0" });
  const writes = vi.spyOn(storage, "setItem");
  const book = profileStateKey(DEFAULT_PROFILE.id);
  const count = () => writes.mock.calls.filter(([key]) => key === book).length;
  return { api, a, b, writes, count };
}

describe("массовые операции с книгой", () => {
  it("отказ в записи не меняет ни одну категорию", async () => {
    const { api, a, writes } = await setup();
    const category = await api.post("/categories", {
      name: "Пакет", kind: "EXPENSE", color: "#123456"
    });
    const parts = [100, 200].map((amount) => ({ amount, categoryId: "cat-food" }));
    const rows = await api.post("/transactions", {
      action: "split", type: "EXPENSE", accountId: a.id, parts: JSON.stringify(parts)
    });
    const changes = rows.map((row) => ({
      id: row.id, from: row.category.id, description: row.description, categoryId: category.id
    }));
    writes.mockRejectedValueOnce(new Error("quota"));
    await expect(api.post("/transactions/categories", { changes })).rejects.toThrow("quota");
    const page = await api.get("/transactions?period=all");
    expect(page.transactions.map((row) => row.category.id)).toEqual(["cat-food", "cat-food"]);
  });

  it("не связывает равные числа в разных валютах как перевод", async () => {
    const { api, a } = await setup();
    const b = await api.post("/accounts", { name: "USD", currency: "USD", balance: 0 });
    const expense = await api.post("/transactions", {
      type: "EXPENSE", amount: 10, categoryId: "cat-food", accountId: a.id
    });
    const categories = (await api.get("/import")).categories;
    const income = await api.post("/transactions", {
      type: "INCOME", amount: 10, accountId: b.id,
      categoryId: categories.find((row) => row.kind === "INCOME")!.id
    });
    await expect(api.post("/transactions", {
      action: "linkTransfer", expenseId: expense.id, incomeId: income.id
    })).rejects.toThrow();
    expect((await api.get("/transactions?period=all")).transactions.every((row) => !row.transferId)).toBe(true);
  });
  it("не перезаписывает пустые проверки и повторный снимок", async () => {
    const { api, count } = await setup();
    await api.post("/debts/auto-pay", {});
    await api.post("/recurring/materialize-all", {});
    expect(count()).toBe(0);
    await api.post("/networth/snapshot", {});
    await api.post("/networth/snapshot", {});
    expect(count()).toBe(1);
  });

  it("одна запись книги для тысячи изменений с сохранением суммы и порядка", async () => {
    const { api, writes, count } = await setup();
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      date: "2026-01-10", amount: "-1", account: "Карта", description: String(i)
    }));
    await api.post("/import", {
      rows: JSON.stringify(rows), amountColumn: "amount", dateColumn: "date",
      descriptionColumn: "description", accountColumn: "account"
    });
    const before = await api.get("/transactions?period=all&limit=all");
    const category = await api.post("/categories", {
      name: "Пакет", kind: "EXPENSE", color: "#123456"
    });
    const changes = before.transactions.map((row) => ({
      id: row.id, from: row.category.id, description: row.description, categoryId: category.id
    }));
    writes.mockClear();
    expect(await api.post("/transactions/categories", { changes })).toEqual({ applied: 1000, skipped: 0 });
    expect(count()).toBe(1);
    expect((await api.post("/transactions/categories", { changes })).applied).toBe(0);
    expect(count()).toBe(1);
    const after = await api.get("/transactions?period=all&limit=all");
    expect(after.transactions.map((row) => row.id)).toEqual(before.transactions.map((row) => row.id));
    expect((await api.get("/accounts")).totalBalance).toBe(19000);
  });

  it("считает оба конца перевода, удаляет один раз, не принимает устаревшее подтверждение", async () => {
    const { api, a, b, writes, count } = await setup();
    const transfer = await api.post("/transactions", {
      action: "transfer", fromAccountId: a.id, toAccountId: b.id, amount: 500
    });
    const selected = [transfer.transactions[0].id];
    const confirmed = await api.get(`/transactions/deletion?id=${selected[0]}`);
    expect(confirmed).toHaveLength(2);
    writes.mockClear();
    await expect(api.post("/transactions/delete", { selected, confirmed: selected })).rejects.toThrow();
    expect(count()).toBe(0);
    expect(await api.post("/transactions/delete", { selected, confirmed })).toEqual({ removed: 2 });
    expect(count()).toBe(1);
    const trashKey = profileStateKey(DEFAULT_PROFILE.id) + TRASH_SUFFIX;
    expect(writes.mock.calls.filter(([key]) => key === trashKey)).toHaveLength(1);
    expect((await api.get("/trash")).entries).toHaveLength(2);
    const accounts = (await api.get("/accounts")).accounts;
    expect(accounts.find((x) => x.id === a.id)?.balance).toBe(20000);
    expect(accounts.find((x) => x.id === b.id)?.balance).toBe(0);
  });

  it("из корзины возвращается вся разделённая покупка", async () => {
    const { api, a } = await setup();
    const parts = [100, 200].map((amount) => ({ amount, categoryId: "cat-food" }));
    const rows = await api.post("/transactions", {
      action: "split", type: "EXPENSE", accountId: a.id, parts: JSON.stringify(parts)
    });
    const selected = [rows[0].id];
    const confirmed = await api.get(`/transactions/deletion?id=${selected[0]}`);
    expect(confirmed).toHaveLength(2);
    await api.post("/transactions/delete", { selected, confirmed });
    const trash = await api.get("/trash");
    await api.post("/trash", { action: "restore", ids: [trash.entries[0].id] });
    expect((await api.get("/accounts")).totalBalance).toBe(19700);
    expect((await api.get("/transactions?period=all")).transactions).toHaveLength(2);
  });
});

it("история долларового счёта не меняется вместе с курсом цели", async () => {
  const { api } = await setup();
  const card = await api.post("/accounts", { name: "USD", balance: 100, currency: "USD" });
  const goal = await api.post("/goals", { title: "Книга", targetAmount: 5000, deadline: "2030-01-01" });
  await api.post("/goals", { action: "deposit", goalId: goal.id, accountId: card.id, amount: 10 });
  await api.post("/fx", { rates: { USD: 120 } });
  api.forgetCachedState();
  const history = await api.get("/balance-history?months=2");
  expect(history.accounts.find((row) => row.id === card.id)?.values).toEqual([100, 90]);
  await api.put("/accounts", { id: card.id, name: "Кошелёк" });
  expect((await api.get("/accounts")).accounts.find((row) => row.id === card.id)).toMatchObject({
    currency: "USD", balance: 90
  });
});

it("котировки в рублях пересчитываются для капитала в долларах", async () => {
  const { api } = await setup();
  await api.put("/settings", { currency: "USD" });
  await api.post("/fx", { rates: { USD: 100 } });
  const state = structuredClone(await api.get("/backup"));
  state.investments.portfolio = [{
    ticker: "A", name: "A", sector: "A", quantity: 10, averageBuyPrice: 200, currentPrice: 250,
    currentValue: 2500, pnl: 500, share: 100, risk: "MEDIUM"
  }];
  expect(portfolioValueAt(state, new Map([["A", 300]]))).toBe(30);
  expect(portfolioValueAt(state, new Map())).toBe(25);
});
