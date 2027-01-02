import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { PROFILE_LIST_KEY, profileStateKey } from "@/lib/api/local/profiles";
import { createBlankState } from "@/lib/api/local/state";
import { buildSampleState } from "@/lib/api/local/sample";

it.each(["legacy", "current"])("recognizes reordered %s deletions during export and recovery", async version => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  const original = (await api.get("/profiles")).activeProfileId;
  const other = await api.post("/profiles/create", { name: "Other" });
  const key = profileStateKey(other.id);
  await api.delete(`/profiles?id=${other.id}`);
  const raw = version === "legacy" ? createBlankState([]) : await disk.getItem<Record<string, unknown>>(key);
  if (version === "current") expect(raw).toMatchObject({ profileDeleted: true });
  const reordered = Object.fromEntries(Object.entries(raw!).reverse());
  reordered.currencyRates = Object.fromEntries(Object.entries(reordered.currencyRates as Record<string, number>).reverse());
  await disk.setItem(key, reordered);
  expect((await api.get("/backup/profiles")).profiles.map(p => p.profile.id)).toEqual([original]);
  await disk.removeItem(PROFILE_LIST_KEY);
  expect((await new LocalApiClient(disk).get("/profiles")).profiles.map(p => p.id)).toEqual([original]);
});

it("never hides a live book just because an obsolete deletion flag remained", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  await api.get("/profiles");
  await disk.setItem(profileStateKey("other"), { ...buildSampleState(), profileDeleted: true });
  expect((await api.get("/backup/profiles")).profiles).toHaveLength(2);
});
