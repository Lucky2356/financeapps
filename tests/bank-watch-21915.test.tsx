// @vitest-environment jsdom
import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { BankWatch } from "@/components/bank/bank-watch";
import { BANK_CONFIG_EVENT } from "@/lib/platform/android-bank";
import { unreadAlerts } from "@/lib/bank/unread";

const { state, invoke, write, flush } = vi.hoisted(() => ({
  state: { owner: "", enabled: true, sources: "" }, invoke: vi.fn(), write: vi.fn(), flush: vi.fn()
}));
vi.mock("@/lib/platform/device", () => ({ isAndroidShell: () => true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/lib/storage/private-extras", () => ({ flushExtras: flush }));
vi.mock("@/lib/storage/mine", () => ({
  currentWho: () => state.owner,
  readMine: (key: string) => key === "bank-sources" ? state.sources : key === "bank-notifications" && state.enabled ? "1" : null,
  writeMine: write
}));
const batch = () => ({ items: JSON.stringify(["a", "b"].map(owner => ({
  owner, receipt: "item-" + owner, at: Date.now(), title: "Кешбэк", text: "500 ₽",
  app: "Bank", package: "test.bank"
}))) });
const sync = "plugin:installer|bank_sync";
const ack = "plugin:installer|bank_ack";
beforeEach(() => {
  state.owner = "a";
  state.sources = "";
  state.enabled = true;
  invoke.mockReset().mockResolvedValue(batch());
  flush.mockReset().mockResolvedValue(undefined);
  write.mockReset();
});

it("acknowledges only the current profile batch after durable storage", async () => {
  let release!: () => void;
  flush.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  render(<BankWatch />);
  await waitFor(() => expect(flush).toHaveBeenCalledOnce());
  expect(invoke).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledWith(sync, { owner: "a", enabled: true, clear: false });
  expect(JSON.parse(write.mock.calls[0][1])).toHaveLength(1);
  await act(async () => release());
  await waitFor(() => expect(invoke).toHaveBeenCalledWith(ack, { owner: "a", receipts: "item-a" }));
});

it("keeps the native copy when the vault write fails and retries on resume", async () => {
  flush.mockRejectedValueOnce(new Error("locked"));
  render(<BankWatch />);
  await waitFor(() => expect(flush).toHaveBeenCalledOnce());
  expect(invoke).toHaveBeenCalledOnce();
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith(ack, { owner: "a", receipts: "item-a" }));
});

it("never writes a late response to another profile and passes opt-out to Android", async () => {
  let finish!: (value: ReturnType<typeof batch>) => void;
  invoke.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<BankWatch />);
  await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  state.owner = "b";
  await act(async () => finish(batch()));
  expect(write).not.toHaveBeenCalled();
  state.enabled = false;
  act(() => window.dispatchEvent(new Event(BANK_CONFIG_EVENT)));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith(sync, { owner: "b", enabled: false, clear: false }));
  expect(write).not.toHaveBeenCalled();
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("propagates the selected packages and leaves overflow in the native inbox", async () => {
  state.sources = "test.bank";
  invoke.mockResolvedValueOnce({ items: JSON.stringify(Array.from({ length: 251 }, (_, i) => ({
    ...JSON.parse(batch().items)[0], receipt: "r" + i, nativeKey: String(i)
  }))) });
  render(<BankWatch />);
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  expect(invoke).toHaveBeenCalledWith(sync, { owner: "a", enabled: true, clear: false, sources: "test.bank" });
  expect(JSON.parse(write.mock.calls[0][1])).toHaveLength(250);
  expect(invoke.mock.calls[1][1].receipts).not.toContain("r250");
});

it("preserves two equal lines from a selected source without duplicating a replay", async () => {
  state.sources = "test.bank";
  const at = Date.now();
  const items = ["key", "key:1", "key"].map((nativeKey, i) => ({
    owner: "a", receipt: "r" + i, at, title: "Банк", text: "Покупка 10:00:00-1 000 ₽",
    app: "Bank", package: "test.bank", nativeKey, grouped: true
  }));
  invoke.mockResolvedValue({ items: JSON.stringify(items) });
  render(<BankWatch />);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith(ack, { owner: "a", receipts: "r0,r1,r2" }));
  const saved = JSON.parse(write.mock.calls[0][1]);
  expect(saved).toHaveLength(2);
  for (const row of saved) expect(row).toMatchObject({ type: "EXPENSE", amount: 1000, review: true });
});

it("keeps unfamiliar formats encrypted and exposes no text in the review list", async () => {
  state.sources = "test.bank";
  const at = Date.now();
  const items = ["Покупка 1 23 ₽", "Завтра автоплатёж 500 ₽", "Покупка 100 ₽. Код 1234", "Покупка 450 ₽"]
    .map((text, i) => ({ owner: "a", receipt: "r" + i, at, title: "Банк", text,
      package: "test.bank", app: "Bank", nativeKey: String(i) }));
  invoke.mockResolvedValue({ items: JSON.stringify(items) });
  const { unmount } = render(<BankWatch />);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith(ack, { owner: "a", receipts: "r1,r2,r3" }));
  expect(unreadAlerts("a")).toEqual([{ receipt: "r0", at }]);
  expect(unreadAlerts("b")).toEqual([]);
  expect(JSON.parse(write.mock.calls[0][1])).toHaveLength(1);
  unmount();
  expect(unreadAlerts("a")).toEqual([]);
});
