import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { LOCAL_COPIES_KEEP } from "@/lib/api/local/local-copies";
import { buildSampleState } from "@/lib/api/local/sample";
import { PROFILE_LIST_KEY, profileStateKey } from "@/lib/api/local/profiles";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

async function fixture() {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  const first = structuredClone(await api.get("/profiles"));
  const other = await api.post("/profiles/create", { name: "Other" });
  const key = profileStateKey(other.id);
  const original = buildSampleState();
  await disk.setItem(key, original);
  return { disk, api, first, other, key, original };
}

it("includes live unlisted books in archives and undo, never deleted books or sidecars", async () => {
  const { disk, api, first, other, key, original } = await fixture();
  const deleted = await api.post("/profiles/create", { name: "Deleted" });
  await api.delete(`/profiles?id=${deleted.id}`);
  await disk.setItem(key + ":base", original);
  await disk.setItem(PROFILE_LIST_KEY, first);
  const archive = await api.get("/backup/profiles");
  expect(archive.profiles.map(p => p.profile.id)).toEqual([first.activeProfileId, other.id]);
  expect(archive.profiles[1].backup.transactions).toMatchObject(original.transactions);
  expect((await api.post("/backup/local-copies", { action: "take" })).operations).toBe(original.transactions.length);
  await api.delete("/storage/clear");
  expect((await api.get("/backup/profiles")).profiles).toHaveLength(1);
  await api.post("/backup/before-clear", {});
  expect((await api.get("/profiles")).profiles).toHaveLength(2);
  await api.post("/profiles/switch", { profileId: other.id });
  expect((await api.get("/backup")).transactions).toMatchObject(original.transactions);
});

it("rejects incomplete snapshots before rotation or clearing and permits explicit repair", async () => {
  const { disk, api, key, original, other } = await fixture();
  const good = await api.post("/backup/local-copies", { action: "take" });
  const damaged = structuredClone(original);
  Reflect.deleteProperty(damaged.investments, "portfolio");
  await disk.setItem(key, damaged);
  for (let i = 0; i < LOCAL_COPIES_KEEP; i++) {
    await expect(api.post("/backup/local-copies", { action: "take" })).rejects.toThrow();
  }
  await expect(api.delete("/storage/clear")).rejects.toThrow();
  expect(await disk.getItem(key)).toEqual(damaged);
  expect(await api.get("/backup/local-copies")).toEqual([good]);
  await api.post("/backup/local-copies", { action: "restore", id: good.id });
  await api.post("/profiles/switch", { profileId: other.id });
  expect((await api.get("/backup")).investments.portfolio).toMatchObject(original.investments.portfolio);
});
