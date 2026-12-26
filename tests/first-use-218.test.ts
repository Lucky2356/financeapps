import { expect, it, vi } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { categoryShortcuts, lastOfType } from "@/components/quick-add-fab/helpers";

const card = { name: "Карта", type: "DEBIT_CARD", balance: "8 200,50" };
const cash = { name: "Кошелёк", type: "CASH", balance: "300" };
const setup = { action: "setup", rows: [card, cash] } as const;

it("creates all selected accounts in one save and can forecast without transactions", async () => {
  const storage = new MemoryStorageAdapter();
  const api = new LocalApiClient(storage);
  expect(await api.get("/dashboard")).toMatchObject({ hasAccounts: false, hasEntries: false });
  await expect(
    api.post("/accounts", { action: "setup", rows: [card, { ...cash, balance: "ошибка" }] })
  ).rejects.toThrow();
  expect((await api.get("/accounts")).accounts).toHaveLength(0);
  await api.post("/accounts", setup);
  const restarted = new LocalApiClient(storage);
  expect(await restarted.get("/dashboard")).toMatchObject({
    hasAccounts: true,
    hasEntries: false,
    netWorth: 8500.5
  });
  expect((await restarted.get("/payday?schedule=daily")).forecast).toMatchObject({
    liquid: 8500.5,
    daysLeft: 1,
    perDay: 8500.5
  });
  expect((await restarted.get("/payday")).forecast).toBeNull();
});
it("can retry setup after a failed save without duplicating money", async () => {
  const storage = new MemoryStorageAdapter();
  const api = new LocalApiClient(storage);
  await api.get("/accounts");
  vi.spyOn(storage, "setItem").mockRejectedValueOnce(new Error("full"));
  await expect(api.post("/accounts", setup)).rejects.toThrow();
  const app = new LocalApiClient(storage);
  await app.post("/accounts", setup);
  expect((await app.get("/accounts")).accounts.map((a) => a.balance)).toEqual([8200.5, 300]);
});
it("orders valid shortcuts by recent use, ignoring transfers and adjustments", async () => {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  await api.post("/accounts", setup);
  const { accounts, categories } = await api.get("/import");
  const id = accounts[0].id;
  for (const amount of [50, 100])
    await api.post("/transactions", {
      accountId: id,
      type: "EXPENSE",
      categoryId: "cat-food",
      date: "2026-01-03",
      amount
    });
  await api.post("/accounts", { action: "reconcile", id, expectedBalance: 8050.5, balance: 8000 });
  const ledger = await api.get("/transactions?period=all");
  expect(lastOfType(ledger, "EXPENSE")?.category.id).toBe("cat-food");
  const quick = categoryShortcuts(categories, ledger, "EXPENSE");
  expect(quick[0].id).toBe("cat-food");
  expect(quick.every((c) => c.kind === "EXPENSE" && c.label !== "Сверка с банком")).toBe(true);
  expect(new Set(quick.map((c) => c.id)).size).toBe(3);
  expect(categoryShortcuts(categories, ledger, "TRANSFER")).toEqual([]);
  expect(categoryShortcuts(categories, ledger, "INCOME").every((c) => c.kind === "INCOME")).toBe(
    true
  );
});
