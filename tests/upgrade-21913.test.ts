import { readFileSync, writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

async function seed() {
  const storage = new MemoryStorageAdapter();
  const api = new LocalApiClient(storage);
  await api.post("/sample", {});
  await api.post("/debts", { name: "Synthetic loan", kind: "LOAN", balance: "50000", minPayment: "1000" });
  const tab = await api.post("/sheets", { action: "create", name: "Audit", kind: "free" });
  await api.post("/sheet", { sheetId: tab.id, action: "setFree", cells: [
    { r: 0, c: 0, input: "123.45" }, { r: 1, c: 0, input: "200" },
    { r: 2, c: 0, input: "=SUM(A1:A2)" },
    { r: 0, c: 1, input: "1E3-20" }, { r: 1, c: 1, input: "20" },
    { r: 2, c: 1, input: "=SUM(B1:B2)" }
  ] });
  const reopened = new LocalApiClient(storage);
  const dashboard = await reopened.get("/dashboard");
  const backup = await reopened.get("/backup");
  const entries = await Promise.all((await storage.keys()).map(async key => [key, await storage.getItem(key)]));
  return JSON.stringify({ entries, backup, netWorth: dashboard.netWorth, trend: dashboard.netWorthTrend, sheet: tab.id });
}

it("retains the entire book across an upgrade including lots, debt and formulas", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
  try {
    const raw = process.env.UPGRADE_SOURCE ? readFileSync(process.env.UPGRADE_SOURCE, "utf8") : await seed();
    if (process.env.UPGRADE_EXPORT) writeFileSync(process.env.UPGRADE_EXPORT, raw, { flag: "wx" });
    const { entries, backup, netWorth, trend, sheet } = JSON.parse(raw);
    expect(backup.accounts.length).toBeGreaterThan(0);
    expect(backup.transactions.length).toBeGreaterThan(0);
    expect(backup.investments.portfolio[0].lots.length).toBeGreaterThan(0);
    expect(backup.liabilities).toHaveLength(1);
    expect(backup.freeCells).toHaveLength(6);
    const storage = new MemoryStorageAdapter();
    for (const [key, value] of entries) await storage.setItem(key, value);
    const api = new LocalApiClient(storage);
    const dashboard = await api.get("/dashboard");
    expect(dashboard.netWorth).toBe(netWorth);
    expect(JSON.parse(JSON.stringify(dashboard.netWorthTrend))).toEqual(trend);
    const restored = JSON.parse(JSON.stringify(await api.get("/backup")));
    // New archives mark their format and explicitly store the previously
    // optional purchase debit list. Existing debits must survive unchanged.
    expect(restored).toEqual(process.env.UPGRADE_EXPORT ? backup : {
      ...backup,
      archiveVersion: 1,
      investments: { purchaseDebits: [], ...backup.investments }
    });
    const book = await api.get(`/workbook?sheet=${sheet}`);
    expect(book.free?.cells.find(cell => cell.input === "=SUM(A1:A2)")?.value).toBe(323.45);
    // v2.19.13 misread the text identifier as arithmetic. Check the corrected result independently.
    if (!process.env.UPGRADE_EXPORT) {
      expect(book.free?.cells.find(cell => cell.input === "=SUM(B1:B2)")?.value).toBe(20);
    }
  } finally {
    vi.useRealTimers();
  }
});
