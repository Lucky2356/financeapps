import { expect, it } from "vitest";
import { mergeBooks } from "@/lib/sync/merge";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { SyncingStorageAdapter } from "@/lib/storage/SyncingStorageAdapter";
import { FakeSyncServer } from "./helpers/fake-sync-server";
import { buildSampleState } from "@/lib/api/local/sample";

it("keeps both new profiles and the local selection", () => {
  const local = { profiles: [{ id: "A" }], activeProfileId: "A" };
  const remote = { profiles: [{ id: "B" }], activeProfileId: "B" };
  const report = mergeBooks({ profiles: [] }, local, remote);
  expect(report.state).toMatchObject({ profiles: [{ id: "A" }, { id: "B" }], activeProfileId: "A" });
  expect(report.differs).toBe(true);
});

it("respects deletion of an empty planned month", () => {
  const initial = { planMonths: ["2026-01"] };
  expect(mergeBooks(initial, { planMonths: [] }, initial).state.planMonths).toEqual([]);
});

it("keeps an independent cell edit in conflicts even when deletion is more recent", () => {
  const cell = { id:"x", value:10, updatedAt:"2026-01-01T10:00:00Z" };
  const a = {freeCells:[{...cell,value:333,updatedAt:"2026-01-01T11:00:00Z"}]};
  const b = {freeCells:[],deletions:[{collection:"freeCells",key:"x",deletedAt:"2026-01-01T12:00:00Z"}]};
  expect(mergeBooks({freeCells:[cell]},a,b).conflicts).toHaveLength(1);
});

it("does not commit a delayed response after stopping sync", async () => {
  const disk=new MemoryStorageAdapter();
  const sync=new SyncingStorageAdapter(disk);
  const remote=new FakeSyncServer();
  const slot="localFinanceState_default";
  remote.seed(slot,{v:1,alg:"AES-GCM",iv:"demo",ct:"demo"});
  let resume!:()=>void;
  let entered!:()=>void;
  const wait = new Promise<void>(r=>{resume=r});
  const started = new Promise<void>(r=>{entered=r});
  await sync.start(remote,async (_slot,_mine,body)=>{entered();await wait;return {body,differs:false}});
  await started;
  sync.stop();
  resume();
  await sync.flush();
  expect(await disk.getItem(slot)).toBeNull();
  expect(sync.status).toBe("off");
});

it("refuses lossy or inconsistent restores", async () => {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  const s = buildSampleState();
  for(const rows of ["broken", [{...s.transactions[0],amount:"invalid"}], [s.transactions[0],s.transactions[0]]]){
    await expect(api.post("/backup",{backup:{...s,transactions:rows}})).rejects.toThrow();
  }
  await expect(api.post("/backup",{backup:{...s,accounts:[]}})).rejects.toThrow();
});

it("keeps the previous data after clearing an already empty book", async () => {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  await api.post("/accounts", { name: "Bank", type: "CASH", balance: "1" });
  await api.delete("/storage/clear");
  await api.delete("/storage/clear");
  await api.post("/backup/before-clear", {});
  expect((await api.get("/accounts")).accounts).toHaveLength(1);
});

it("rolls an interrupted restore back before the next read", async () => {
  const disk = new MemoryStorageAdapter();
  const api = new LocalApiClient(disk);
  await api.post("/accounts", { name: "Bank", type: "CASH", balance: "1" });
  const slot = "localFinanceState_profile-default";
  const value = await disk.getItem(slot);
  expect(value).toBeTruthy();
  await disk.setItem("restore-in-progress:device", {
    list: await disk.getItem("profileList"),
    previous: [{ id: "profile-default", value }]
  });
  await disk.setItem(slot, buildSampleState());
  const restarted = new LocalApiClient(disk);
  expect((await restarted.get("/accounts")).accounts.map(a => a.name)).toEqual(["Bank"]);
  expect(await disk.getItem("restore-in-progress:device")).toBeNull();
});
