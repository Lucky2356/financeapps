// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setAmountsHidden } from "@/lib/preferences";
import { PhoneReminders } from "@/components/phone-reminders";
import { updateWidget } from "@/lib/platform/android-notify";

vi.mock("@/lib/platform/device", () => ({ isAndroidShell: () => true }));
vi.mock("@/lib/platform/android-notify", () => ({
  updateWidget: vi.fn().mockResolvedValue(undefined),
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
