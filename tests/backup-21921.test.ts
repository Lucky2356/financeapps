import { expect, it } from "vitest";
import { buildSampleState } from "@/lib/api/local/sample";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { LOCAL_COPIES_KEEP } from "@/lib/api/local/local-copies";
import { DEFAULT_PROFILE, profileStateKey } from "@/lib/api/local/profiles";
import { mergeBooks } from "@/lib/sync/merge";
import { createInitialState } from "@/lib/api/local/state";
import { ARCHIVE_ARRAYS, storedBook } from "@/lib/api/local/settings";
import { readableState } from "@/lib/api/local/backup-restore";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import type { LocalState } from "@/lib/api/local/state";

async function setup() {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  const other = await api.post("/profiles/create", { name: "Other" });
  await api.post("/profiles/switch", { profileId: other.id });
  await api.post("/sheets", { action: "importWorkbook", sheets: [
    { name: "Plan", kind: "free", grid: [["5", "=A1*2"]] }
  ] });
  const key = profileStateKey(other.id);
  const raw = structuredClone((await disk.getItem<LocalState>(key))!);
  expect(raw.freeCells).toHaveLength(2);
  return { api, disk, key, raw, other };
}

it("checks each ledger section before applying optional defaults", async () => {
  const { raw } = await setup();
  expect(readableState(raw)).toBeTruthy();
  for (const section of new Set([...ARCHIVE_ARRAYS, ...Object.keys(raw).filter(key => Array.isArray(Reflect.get(raw, key)))])) {
    const bad = { ...raw };
    Reflect.deleteProperty(bad, section);
    expect(readableState(bad), section).toBeNull();
  }
  for (const section of ["portfolio", "watchlist", "purchaseDebits"]) {
    const bad = structuredClone(raw);
    Reflect.deleteProperty(bad.investments, section);
    expect(readableState(bad), section).toBeNull();
  }
});

it("does not export an incomplete active sheet, with or without a warm cache", async () => {
  const { api, disk, key, raw } = await setup();
  delete raw.freeCells;
  await disk.setItem(key, raw);
  for (const client of [api, new LocalApiClient(disk)]) {
    await expect(client.get("/backup")).rejects.toThrow();
    await expect(client.get("/backup/profiles")).rejects.toThrow();
  }
});

it("keeps the working copy and prevents clearing after a legacy sheet loses its cells", async () => {
  const { api, disk, key, raw, other } = await setup();
  await api.post("/profiles/switch", { profileId: DEFAULT_PROFILE.id });
  const good = await api.post("/backup/local-copies", { action: "take" });
  Reflect.deleteProperty(raw, "localSectionsVersion");
  delete raw.freeCells;
  await disk.setItem(key, raw);
  const reopened = new LocalApiClient(disk);
  for (let i = 0; i < LOCAL_COPIES_KEEP; i++) {
    await expect(reopened.post("/backup/local-copies", { action: "take" })).rejects.toThrow();
  }
  await expect(reopened.get("/backup/profiles")).rejects.toThrow();
  await expect(reopened.delete("/storage/clear")).rejects.toThrow();
  expect(await reopened.get("/backup/local-copies")).toEqual([good]);
  await reopened.post("/backup/local-copies", { action: "restore", id: good.id });
  await reopened.post("/profiles/switch", { profileId: other.id });
  expect((await reopened.get("/backup")).freeCells?.map(cell => cell.input)).toEqual(["5", "=A1*2"]);
});

it("preserves the prior undo point across shuffled keys and a truncated replacement", async () => {
  class Disk extends MemoryStorageAdapter {
    truncate = false;
    async setItem<T>(key: string, value: T) {
      if (this.truncate && key.endsWith(":before-clear")) {
        this.truncate = false;
        return super.setItem(key, { states: {} });
      }
      return super.setItem(key, value);
    }
  }
  const disk = new Disk();
  const api = new LocalApiClient(disk);
  await api.post("/sample", {});
  const original = (await api.get("/backup")).transactions;
  expect(original.length).toBeGreaterThan(0);
  await api.delete("/storage/clear");
  const key = profileStateKey(DEFAULT_PROFILE.id);
  const blank = (await disk.getItem<LocalState>(key))!;
  await disk.setItem(key, Object.fromEntries(Object.entries(blank).reverse()));
  await api.delete("/storage/clear");
  await api.post("/accounts", { name: "One", balance: "20", currency: "RUB" });
  disk.truncate = true;
  await expect(api.delete("/storage/clear")).rejects.toThrow();
  expect((await api.get("/backup")).accounts[0].name).toBe("One");
  await api.post("/backup/before-clear", {});
  expect((await api.get("/backup")).transactions).toHaveLength(original.length);
});

it("keeps a mixed-version merge readable with no tombstones on the older device", () => {
  const older = createInitialState();
  const newer = storedBook(older);
  for (const base of [older, newer, null]) {
    expect(readableState(mergeBooks(base, newer, older).state)).toBeTruthy();
    expect(readableState(mergeBooks(base, older, newer).state)).toBeTruthy();
  }
});

it.each(["transactions", "goals", "portfolio"])("rejects incomplete unmarked v19 ledgers without %s", async key => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  await api.get("/dashboard");
  const raw = buildSampleState();
  Reflect.deleteProperty(key === "portfolio" ? raw.investments : raw, key);
  await disk.setItem(profileStateKey(DEFAULT_PROFILE.id), raw);
  await expect(api.get("/backup")).rejects.toThrow();
  await expect(new LocalApiClient(disk).get("/backup")).rejects.toThrow();
});
