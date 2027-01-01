// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { refreshPhoneReminders } from "@/components/phone-reminders";
import { askNotifications, cancelReminders, scheduleReminders } from "@/lib/platform/android-notify";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => false }));
vi.mock("@/lib/platform/device", () => ({ isAndroidShell: () => true }));
vi.mock("@/lib/platform/android-notify", () => ({
  askNotifications: vi.fn().mockResolvedValue(false),
  cancelReminders: vi.fn().mockResolvedValue(undefined),
  scheduleReminders: vi.fn(),
  updateWidget: vi.fn().mockResolvedValue(undefined),
  redactReminders: vi.fn()
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: async (path: string) => path.startsWith("/transactions")
    ? { pagination: { total: 0 } } : path === "/settings" ? { paymentReminders: false } : null }
}));

it("resets the page after sorting or replacing a dataset of the same size", () => {
  const rows = Array.from({length: 105}, (_, i) => "item-" + i);
  const table = (data: string[]) => <ResponsiveTable rows={data} rowKey={row => row}
    columns={[{header: "name", cell: row => row}]} />;
  const { rerender } = render(table(rows));
  fireEvent.click(screen.getAllByRole("button")[1]);
  expect(screen.queryByText("item-0")).toBeNull();
  rerender(table([...rows].reverse()));
  expect(screen.getByText("item-104")).toBeTruthy();
  expect(screen.getByText("item-100")).toBeTruthy();
  expect(screen.queryByText("item-0")).toBeNull();
});

it("clears stale reminders after permission was denied", async () => {
  await refreshPhoneReminders();
  expect(askNotifications).toHaveBeenCalledOnce();
  expect(cancelReminders).toHaveBeenCalledOnce();
  expect(scheduleReminders).not.toHaveBeenCalled();
});
