import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { profileStateKey } from "@/lib/api/local/profiles";
import { buildSampleState } from "@/lib/api/local/sample";
import { photoKey } from "@/lib/photos/receipt-photo";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

const jpeg = "data:image/jpeg;base64," + "A".repeat(2000);

async function sourceWithPhoto() {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  const account = await api.post("/accounts", { name: "Test", balance: "800" });
  const category = (await api.get("/categories")).categories.find(row => row.kind === "EXPENSE")!;
  const tx = await api.post("/transactions", {
    amount: "20", type: "EXPENSE", accountId: account.id, categoryId: category.id, date: "2026-10-20"
  });
  await api.post("/photos", { transactionId: tx.id, data: jpeg, place: "synced" });
  return { api, id: tx.id };
}

it("rejects a missing ledger and incomplete links before replacing local data", async () => {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  const book = buildSampleState();
  await api.post("/backup", { backup: book });
  const partial: Partial<typeof book> = { ...book };
  delete partial.transactions;
  for (const backup of [partial, ...[
    { transferId: "orphan" }, { liabilityId: "missing" }, { splitGroupId: "orphan" }
  ].map(link => ({ ...book, transactions: [{ ...book.transactions[0], ...link }] }))]) {
    await expect(api.post("/backup", { backup })).rejects.toThrow();
    await expect(api.post("/backup/merge", { backup })).rejects.toThrow();
    expect((await api.get("/backup")).transactions).toHaveLength(book.transactions.length);
  }
});

it.each(["/backup", "/backup/profiles"] as const)("restores synced photos on merge of %s", async path => {
  const { api, id } = await sourceWithPhoto();
  const target = new LocalApiClient(new MemoryStorageAdapter());
  const backup = await api.get(path);
  await target.post("/backup/merge", { backup });
  await target.post("/backup/merge", { backup });
  expect(await target.get(`/photos?id=${id}`)).toEqual({ photo: jpeg, place: "synced", missing: false });
  expect((await target.get("/backup")).transactions).toHaveLength(1);
});

it("refuses to report successful all-profile export with a missing inactive book", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  const other = await api.post("/profiles/create", { name: "Second" });
  await disk.removeItem(profileStateKey(other.id));
  await expect(api.get("/backup/profiles")).rejects.toThrow();
});

it("rolls back profiles, photos and the first ledger after a second ledger write fails", async () => {
  const { api, id } = await sourceWithPhoto();
  const other = await api.post("/profiles/create", { name: "Second" });
  const backup = await api.get("/backup/profiles");
  class FailingStorage extends MemoryStorageAdapter {
    override async setItem<T>(key: string, value: T) {
      if (key === profileStateKey(other.id)) throw new Error("storage full");
      await super.setItem(key, value);
    }
  }
  const disk = new FailingStorage();
  const target = new LocalApiClient(disk);
  const before = structuredClone(await target.get("/profiles"));
  await expect(target.post("/backup/merge", { backup })).rejects.toThrow("storage full");
  expect(await target.get("/profiles")).toEqual(before);
  expect((await target.get("/backup")).transactions).toHaveLength(0);
  expect(await disk.getItem(photoKey(id, "synced"))).toBeNull();
  expect(await disk.getItem("restore-in-progress:device")).toBeNull();
});
