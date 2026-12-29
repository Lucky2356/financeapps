// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SecuritySearch } from "@/components/investments/security-search";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ apiClient: { get } }));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ locale: "en", t: (key: string) => key })
}));

const stock = { ticker: "SBER", name: "Sber", assetKind: "STOCK" as const };
const bond = { ticker: "SU123", name: "Bond", assetKind: "BOND" as const };

afterEach(() => {
  cleanup();
  get.mockReset();
  localStorage.removeItem("security-search-recent");
});

it("does not substitute the first result for the selected ticker", async () => {
  const select = vi.fn();
  get.mockResolvedValue({ results: [{ ...bond, price: 99 }] });
  render(<SecuritySearch currency="RUB" owned={[stock]} onSelect={select} />);
  fireEvent.click(screen.getByText("SBER"));
  expect((await screen.findByRole("alert")).textContent).toContain("SBER");
  expect(select).not.toHaveBeenCalled();
});

it("ignores a stale response and filters the suggestions without typing", async () => {
  const select = vi.fn();
  const waiting = Promise.withResolvers<unknown>();
  get.mockReturnValueOnce(waiting.promise).mockResolvedValueOnce({ results: [{ ...bond, price: 99 }] });
  render(<SecuritySearch currency="RUB" owned={[stock, bond]} onSelect={select} />);
  fireEvent.click(screen.getByText("SBER"));
  fireEvent.click(screen.getByText("SU123"));
  await act(async () => { waiting.resolve({ results: [{ ...stock, price: 1 }] }); });
  expect(select).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ ticker: "SU123" }));
  fireEvent.click(screen.getByRole("button", { name: "inv.kind.BOND" }));
  expect(screen.queryByText("SBER")).toBeNull();
  expect(screen.getByText("SU123")).toBeTruthy();
});

it("clears old results immediately and distinguishes a network failure", async () => {
  const select = vi.fn();
  get.mockResolvedValueOnce({ results: [{ ...stock, price: 1 }] }).mockRejectedValueOnce(new Error("offline"));
  render(<SecuritySearch currency="RUB" onSelect={select} />);
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "S" } });
  await screen.findByText("SBER");
  fireEvent.click(screen.getByRole("button", { name: "inv.kind.BOND" }));
  expect(screen.queryByText("SBER")).toBeNull();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(select).not.toHaveBeenCalled();
  await screen.findByText(/Market data unavailable/);
});
