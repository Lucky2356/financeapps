import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { createTransfer, upsertAccount } from "@/lib/api/local/ledger";
import { buildSampleState } from "@/lib/api/local/sample";
import { createInitialState } from "@/lib/api/local/state";
import { DEFAULT_PROFILE, profileStateKey } from "@/lib/api/local/profiles";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { photoKey } from "@/lib/photos/receipt-photo";

const client = () => new LocalApiClient(new MemoryStorageAdapter());

it("refuses partial archives on replacement and merge without dropping investments", async () => {
  const api = client();
  await api.post("/backup", { backup: buildSampleState() });
  const book = await api.get("/backup");
  expect(book.investments.portfolio.length).toBeGreaterThan(0);
  for (const key of ["portfolio", "sheetCells", "realizedInvestmentEvents", "deletions", "currencyRates", "rules", "watchlist"]) {
    const backup = structuredClone(book);
    Reflect.deleteProperty(["portfolio", "watchlist"].includes(key) ? backup.investments : backup, key);
    for (const route of ["/backup", "/backup/merge"] as const) {
      await expect(api.post(route, { backup })).rejects.toThrow();
    }
    expect((await api.get("/backup")).investments.portfolio).toEqual(book.investments.portfolio);
  }
});

it("keeps historical archives without optional worksheets readable", async () => {
  const api = client();
  const book = { ...buildSampleState(), appVersion: "2.19.15" };
  await api.post("/backup", { backup: book });
  expect((await api.get("/backup")).transactions).toHaveLength(book.transactions.length);
});

it.each(["RUB", "USD"])("checks both legs of a transfer to %s including legacy markers", async currency => {
  const book = createInitialState();
  const a = upsertAccount(book, { name: "A", balance: "800", currency: "RUB" }, "POST");
  const b = upsertAccount(book, { name: "B", balance: "0", currency }, "POST");
  createTransfer(book, { amount: "500", date: "2027-01-02", fromAccountId: a.id, toAccountId: b.id, fxRate: "90" });
  const api = client();
  await api.post("/backup", { backup: book });
  const credit = book.transactions.find(row => row.type === "INCOME")!;
  credit.amount = 5;
  for (const legacy of [false, true]) {
    if (legacy) for (const row of book.transactions) delete row.transferId;
    await expect(api.post("/backup", { backup: book })).rejects.toThrow();
    await expect(api.post("/backup/merge", { backup: book })).rejects.toThrow();
  }
});

it("does not recreate a missing active book during backup or after restart", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  await api.post("/backup", { backup: buildSampleState() });
  await api.post("/profiles/create", { name: "Other" });
  const key = profileStateKey(DEFAULT_PROFILE.id);
  await disk.removeItem(key);
  for (const reader of [api, new LocalApiClient(disk)]) {
    await expect(reader.get("/backup/profiles")).rejects.toThrow();
    await expect(reader.get("/backup")).rejects.toThrow();
    expect(await disk.getItem(key)).toBeNull();
  }
  const recovering = new LocalApiClient(disk);
  const original = buildSampleState();
  await recovering.post("/backup", { backup: original });
  expect((await recovering.get("/backup")).transactions).toHaveLength(original.transactions.length);
});

it("never marks an archive complete when a synced receipt is missing", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  const book = buildSampleState();
  await api.post("/backup", { backup: book });
  const id = book.transactions[0].id;
  await api.post("/photos", { transactionId: id, place: "synced", data: "data:image/jpeg;base64," + "A".repeat(2000) });
  const backup = await api.get("/backup");
  expect(backup.receipts).toHaveLength(1);
  await disk.removeItem(photoKey(id, "synced"));
  await expect(api.get("/backup")).rejects.toThrow();
  await expect(api.get("/backup/profiles")).rejects.toThrow();
  delete backup.receipts;
  await expect(client().post("/backup", { backup })).rejects.toThrow();
  await expect(client().post("/backup/merge", { backup })).rejects.toThrow();
});
