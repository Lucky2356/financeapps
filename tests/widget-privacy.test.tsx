// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/lib/preferences";
import { PhoneReminders } from "@/components/phone-reminders";
import { nextPhoneUpdate, protectPhone, resumePhoneUpdates, writePhoneUpdate } from "@/lib/platform/phone-privacy";
import { cancelReminders, redactReminders, updateWidget } from "@/lib/platform/android-notify";

vi.mock("@/lib/platform/device", () => ({ isAndroidShell: () => true }));
vi.mock("@/lib/platform/android-notify", () => ({
  updateWidget: vi.fn().mockResolvedValue(undefined),
  redactReminders: vi.fn(),
  cancelReminders: vi.fn(),
  scheduleReminders: vi.fn(),
  askNotifications: vi.fn()
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: async (path: string) => (path === "/allowance" ? { leftToday: 456 } : null) }
}));

it("updates the Android widget on a privacy toggle even without a new transaction", async () => {
  const view = render(<PhoneReminders />);
  try {
    setAmountsHidden(true);
    expect(updateWidget).toHaveBeenCalledWith(expect.stringContaining("••••"), expect.any(String));
    await waitFor(() => expect(vi.mocked(updateWidget).mock.calls.length).toBeGreaterThan(1));
    expect(vi.mocked(updateWidget).mock.calls.every(([sum]) => !sum.includes("456"))).toBe(true);
    setAmountsHidden(false);
    await waitFor(() =>
      expect(updateWidget).toHaveBeenLastCalledWith(
        expect.stringContaining("456"),
        expect.any(String)
      )
    );
  } finally {
    view.unmount();
    setAmountsHidden(false);
  }
});

it("redacts a pending private write on lock without cancelling scheduled alerts", async () => {
  resumePhoneUpdates();
  await protectPhone("privacy");
  vi.clearAllMocks();
  const ticket = nextPhoneUpdate()!;
  let finish!: () => void;
  const started = new Promise<void>(resolve => {
    void writePhoneUpdate(ticket, () => new Promise<void>(done => {
      finish = done;
      resolve();
    }));
  });
  await started;
  const lock = protectPhone("lock");
  expect(nextPhoneUpdate()).toBeNull();
  finish();
  await lock;
  expect(updateWidget).toHaveBeenCalledWith("••••", "");
  expect(redactReminders).toHaveBeenCalledOnce();
  expect(cancelReminders).not.toHaveBeenCalled();
  const obsoleteWrite = vi.fn();
  await writePhoneUpdate(ticket, obsoleteWrite);
  expect(obsoleteWrite).not.toHaveBeenCalled();
});

it("clears the previous book's alerts on switch and waits for reopening", async () => {
  resumePhoneUpdates();
  vi.clearAllMocks();
  await protectPhone("switch");
  expect(cancelReminders).toHaveBeenCalledOnce();
  expect(updateWidget).toHaveBeenCalledWith("••••", "");
  expect(nextPhoneUpdate()).toBeNull();
  resumePhoneUpdates();
  expect(nextPhoneUpdate()).not.toBeNull();
});
