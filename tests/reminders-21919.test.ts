// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { refreshPhoneReminders } from "@/components/phone-reminders";
import { askNotifications, scheduleReminders } from "@/lib/platform/android-notify";
import { protectPhone, resumePhoneUpdates } from "@/lib/platform/phone-privacy";
import { writeMine } from "@/lib/storage/mine";

const settings = vi.hoisted(() => ({ paymentReminders: true, activeProfileId: "A" }));
vi.mock("@/lib/platform/device", () => ({ isAndroidShell: () => true }));
vi.mock("@/lib/platform/android-notify", () => ({
  askNotifications: vi.fn().mockResolvedValue(true),
  cancelReminders: vi.fn().mockResolvedValue(undefined),
  scheduleReminders: vi.fn().mockResolvedValue(true),
  updateWidget: vi.fn().mockResolvedValue(undefined),
  redactReminders: vi.fn()
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: async (path: string) => {
    if (path === "/settings") return settings;
    if (path === "/profiles") return { activeProfileId: settings.activeProfileId };
    if (path === "/forecast") return { reminderEvents: [
      { type: "EXPENSE", id: "a", date: "2027-01-06", title: "Test", amount: 10 }
    ] };
    if (path === "/budgets") return { budgets: [
      { categoryId: "b", category: "Test", spent: 95, limitAmount: 100 }
    ] };
    if (path === "/accounts") return { accounts: [] };
    return { pagination: { total: 0 } };
  }}
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  localStorage.clear();
  settings.paymentReminders = true;
  settings.activeProfileId = "A";
  resumePhoneUpdates();
});

const at = (hour: number) => vi.setSystemTime(new Date(2027, 0, 5, hour));
const keys = () => vi.mocked(scheduleReminders).mock.calls.at(-1)?.[0]
  .map(item => item.key).filter(key => /^(pay|limit):/.test(key));

it.each(["off", "evening", "denied", "failed", "switch", "delivered"])(
  "restores cancelled future reminders without repeating elapsed ones (%s)", async mode => {
    vi.useFakeTimers();
    at(9);
    writeMine("reminder-evening", mode === "evening" ? "1" : "0");
    await refreshPhoneReminders();
    const initial = keys();
    expect(initial).toHaveLength(2);
    at(mode === "delivered" ? 11 : 9);
    if (mode === "switch") {
      await protectPhone("switch");
      resumePhoneUpdates();
    } else {
      if (mode === "denied") vi.mocked(askNotifications).mockResolvedValueOnce(false);
      else if (mode === "failed") vi.mocked(scheduleReminders).mockResolvedValueOnce(false);
      else settings.paymentReminders = false;
      await refreshPhoneReminders();
    }
    settings.paymentReminders = true;
    at(13);
    vi.mocked(scheduleReminders).mockClear();
    await refreshPhoneReminders();
    expect(keys()).toEqual(mode === "delivered" ? ["limit:2027-01:b:90"] : initial);
  });

it("deduplicates elapsed payment and budget alerts only in their own profile", async () => {
  vi.useFakeTimers();
  at(9);
  await refreshPhoneReminders();
  const initial = keys();
  expect(initial).toHaveLength(2);
  at(13);
  for (const profile of ["B", "A", "B"]) {
    await protectPhone("switch");
    resumePhoneUpdates();
    settings.activeProfileId = profile;
    await refreshPhoneReminders();
    expect(keys()).toEqual(profile === "B" ? initial : []);
  }
});
