import { expect, it, vi } from "vitest";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { EncryptingStorageAdapter } from "@/lib/storage/EncryptingStorageAdapter";
import {
  readExtra,
  flushExtras,
  writeExtra,
  openExtras,
  clearExtras,
  closeExtras,
  EXTRAS_SLOT
} from "@/lib/storage/private-extras";
import { sealBook, openBook } from "@/lib/sync/vault-crypto";
import { DEFAULT_AUTO_BACKUP } from "@/lib/backup/auto-backup";

function key() {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
it("reports a failed sealed draft write, preserves the old value and allows retry", async () => {
  const storage = new MemoryStorageAdapter();
  await openExtras("quota", storage, k => k);
  writeExtra("quota", "quick-add-draft", "previous");
  await flushExtras();
  vi.spyOn(storage, "setItem").mockRejectedValueOnce(new Error("quota"));
  writeExtra("quota", "quick-add-draft", "new");
  await expect(flushExtras()).rejects.toThrow("quota");
  expect(readExtra("quota", "quick-add-draft")).toBe("previous");
  writeExtra("quota", "quick-add-draft", "new");
  await flushExtras();
  expect(await storage.getItem(EXTRAS_SLOT)).toEqual({ "quick-add-draft": "new" });
  closeExtras();
});
it("retries a rejected deletion instead of considering the draft already gone", async () => {
  const storage = new MemoryStorageAdapter();
  await openExtras("retry-delete", storage, k => k);
  writeExtra("retry-delete", "quick-add-draft", "777");
  await flushExtras();
  vi.spyOn(storage, "removeItem").mockRejectedValueOnce(new Error("quota"));
  writeExtra("retry-delete", "quick-add-draft", null);
  await expect(flushExtras()).rejects.toThrow("quota");
  expect(readExtra("retry-delete", "quick-add-draft")).toBe("777");
  writeExtra("retry-delete", "quick-add-draft", null);
  await flushExtras();
  expect(await storage.getItem(EXTRAS_SLOT)).toBeNull();
  closeExtras();
});
it("never includes a rejected draft in queued bank updates, even after successive failures", async () => {
  const storage = new MemoryStorageAdapter();
  await openExtras("queue", storage, k => k);
  writeExtra("queue", "quick-add-draft", "previous");
  await flushExtras();
  vi.spyOn(storage, "setItem")
    .mockRejectedValueOnce(new Error("quota"))
    .mockRejectedValueOnce(new Error("quota"));
  writeExtra("queue", "quick-add-draft", "777");
  const failed = flushExtras();
  writeExtra("queue", "quick-add-draft", "888");
  const failedAgain = flushExtras();
  writeExtra("queue", "bank-suggestions", "bank");
  await expect(failed).rejects.toThrow("quota");
  await expect(failedAgain).rejects.toThrow("quota");
  await flushExtras();
  expect(readExtra("queue", "quick-add-draft")).toBe("previous");
  expect(await storage.getItem(EXTRAS_SLOT)).toEqual({
    "quick-add-draft": "previous", "bank-suggestions": "bank"
  });
  closeExtras();
});
it("keeps local drafts sealed, isolates people and clears even queued writes", async () => {
  const raw = new MemoryStorageAdapter();
  const vault = new EncryptingStorageAdapter(raw);
  vault.unlock(await key());
  const owner = "tester";
  const draft = JSON.stringify({
    v: 1,
    savedAt: Date.now(),
    type: "EXPENSE",
    amount: "1500",
    description: "TEST MARKER"
  });
  await openExtras(owner, vault, (k) => k);
  writeExtra(owner, "quick-add-draft", draft);
  writeExtra(owner, "bank-suggestions", "TEST BANK");
  await flushExtras();
  // An immediate navigation destroys the in-memory session.
  closeExtras();
  expect(await raw.getItem(EXTRAS_SLOT)).not.toBeNull();
  await openExtras(owner, vault, (k) => k);
  const stored = JSON.stringify(await raw.getItem(EXTRAS_SLOT));
  expect(stored).toContain("AES-GCM");
  expect(stored).not.toContain("TEST");
  expect(readExtra(owner, "quick-add-draft")).toBe(draft);
  expect(readExtra("other", "quick-add-draft")).toBeNull();
  closeExtras();
  expect(readExtra(owner, "quick-add-draft")).toBeNull();
  await openExtras(owner, vault, (k) => k);
  expect(readExtra(owner, "bank-suggestions")).toBe("TEST BANK");
  writeExtra(owner, "quick-add-draft", draft);
  await clearExtras(vault);
  expect(await raw.getItem(EXTRAS_SLOT)).toBeNull();
  expect(readExtra(owner, "bank-suggestions")).toBeNull();
  expect(DEFAULT_AUTO_BACKUP.encrypt).toBe(true);
});
it("round-trips an oversized ledger through the same encrypted envelope under 32 MiB", async () => {
  const k = await key();
  const content = JSON.stringify({ rows: "тест".repeat(3200000) });
  const sealed = await sealBook(content, k);
  expect(Buffer.byteLength(JSON.stringify({ body: sealed, baseVersion: 0 }))).toBeLessThan(
    32 * 1024 * 1024
  );
  expect((await openBook(sealed, k)) === content).toBe(true);
}, 30000);
