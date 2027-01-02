import { expect, it } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { buildSampleState } from "@/lib/api/local/sample";
import { DEFAULT_PROFILE, PROFILE_LIST_KEY, profileStateKey } from "@/lib/api/local/profiles";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

it("rebuilds the missing profile directory from books, never from sidecar keys", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  await api.post("/profiles/create", { name: "Other" });
  const ids = (await api.get("/profiles")).profiles.map(p => p.id);
  await disk.setItem(profileStateKey("profile-old") + ":base", buildSampleState());
  await disk.removeItem(PROFILE_LIST_KEY);
  const restored = new LocalApiClient(disk);
  const archive = await restored.get("/backup/profiles");
  expect(archive.profiles.map(p => p.profile.id).sort()).toEqual(ids.sort());
  expect((await restored.get("/profiles")).profiles).toHaveLength(2);
});

it("keeps repair routes available with a missing active book and saves intact books first", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  const original = buildSampleState();
  await api.post("/backup", { backup: original });
  await api.post("/profiles/create", { name: "Other" });
  const copy = await api.post("/backup/local-copies", { action: "take" });
  const key = profileStateKey(DEFAULT_PROFILE.id);
  await disk.removeItem(key);
  const repair = new LocalApiClient(disk);
  const list = await repair.get("/profiles");
  expect(list.profiles).toHaveLength(2);
  expect(await repair.get("/backup/local-copies")).toHaveLength(1);
  await repair.get("/backup/before-upgrade");
  await repair.get("/backup/before-clear");
  expect(await disk.getItem(key)).toBeNull();
  await expect(repair.post("/backup/local-copies", { action: "take" })).rejects.toThrow();
  await repair.post("/backup/local-copies", { action: "restore", id: copy.id });
  expect((await repair.get("/backup")).transactions).toHaveLength(original.transactions.length);
  expect((await repair.get("/backup/local-copies"))[0].reason).toBe("before-restore");
});

it("can restore the only book after its key disappeared", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  await api.post("/backup", { backup: buildSampleState() });
  const copy = await api.post("/backup/local-copies", { action: "take" });
  await disk.removeItem(profileStateKey(DEFAULT_PROFILE.id));
  const repair = new LocalApiClient(disk);
  await repair.post("/backup/local-copies", { action: "restore", id: copy.id });
  expect((await repair.get("/backup")).transactions.length).toBeGreaterThan(0);
  expect(await repair.get("/backup/local-copies")).toHaveLength(1);
});

it("rejects a modern archive with downgraded schema before applying defaults", async () => {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  await api.post("/backup", { backup: buildSampleState() });
  const original = await api.get("/backup");
  const backup = structuredClone(original);
  Reflect.deleteProperty(backup.investments, "portfolio");
  Reflect.set(backup, "schemaVersion", 18);
  for (const route of ["/backup", "/backup/merge"] as const) {
    await expect(api.post(route, { backup })).rejects.toThrow();
    expect((await api.get("/backup")).investments.portfolio).toEqual(original.investments.portfolio);
  }
});
