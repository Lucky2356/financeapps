// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { BankSuggestionsCard } from "@/components/bank/bank-suggestions-card";
import { I18nProvider } from "@/lib/i18n/context";
import { verifiedAccount, parseStored, mergeSuggestions } from "@/lib/bank/suggestions";
import { setAmountsHidden } from "@/lib/preferences";
import { takeQuickAddRequest } from "@/lib/transactions/quick-add-request";

const { post, source, write, state } = vi.hoisted(() => ({
  state: { review: true, amount: 500 },
  post: vi.fn(), write: vi.fn(),
  source: "Покупка 500 ₽ в кафе. Комиссия 12 ₽"
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/storage/mine", () => ({
  LAST_ACCOUNT_KEY: "last",
  readMine: (key: string) => key === "bank-suggestions" ? JSON.stringify([{
    id: "n1", app: "Банк", amount: state.amount, type: "EXPENSE", date: "2026-07-14",
    category: "Кафе", merchant: "Кофейня", at: Date.now(), source, parserVersion: 15, review: state.review
  }]) : null,
  writeMine: write
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: async (path: string) => path === "/import" ? {
      accounts: [{ id: "a", name: "Карта", currency: "RUB" }],
      categories: [{ id: "c", label: "Кафе", kind: "EXPENSE" }]
    } : { transactions: [], rules: [] },
    post
  }
}));

it("уведомление раскрывается по запросу, скрывается вместе с суммами и требует проверки", async () => {
  localStorage.setItem("app-locale", "ru");
  render(<I18nProvider><BankSuggestionsCard currency="RUB" /></I18nProvider>);
  await screen.findByText("Карта · Кафе");
  expect(screen.getByTestId("bank-suggestion")).toHaveTextContent(/14.*2026.*Получено/);
  expect(document.body.innerHTML).not.toContain(source);
  fireEvent.click(screen.getByText("Показать уведомление"));
  expect(screen.getByText(source)).toBeTruthy();
  act(() => setAmountsHidden(true));
  expect(document.body.innerHTML).not.toContain(source);
  expect(screen.queryByText("Показать уведомление")).toBeNull();
  act(() => setAmountsHidden(false));
  expect(document.body.innerHTML).not.toContain(source);
  fireEvent.click(screen.getByText("Проверить"));
  expect(write).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  const request = takeQuickAddRequest();
  expect(request?.prefill).toMatchObject({ accountId: "a", categoryId: "c", amount: 500 });
  expect(JSON.stringify(request)).not.toContain(source);
  expect(screen.getByTestId("bank-suggestion")).toBeVisible();
  fireEvent.click(screen.getByText("Проверить"));
  expect(write).not.toHaveBeenCalled();
  const retry = takeQuickAddRequest();
  expect(retry?.suggestion?.review).toBe(true);
  await act(async () => { await retry?.suggestion?.recorded("tx1", "tx2"); });
  expect(write).toHaveBeenCalledWith("bank-recorded", JSON.stringify(["tx1", "tx2"]));
  expect(write).toHaveBeenCalledWith("bank-suggestions", "[]");
});

it("не выбирает случайный счёт и не теряет одинаковые покупки", () => {
  const [item] = parseStored(JSON.stringify([{
    id: "n", type: "EXPENSE", at: Date.now(), amount: 500, date: "2026-07-14",
    source: "Покупка 12:45 UTC+3 500 ₽", review: false, card: "1234"
  }]));
  expect(item.review).toBe(true);
  const a = { id: "a", currency: "RUB", name: "Карта 1234" };
  const b = { ...a, id: "b" };
  expect(verifiedAccount(item, [a, b])).toBeNull();
  expect(verifiedAccount(item, [{ ...a, name: "Карта 12345" }])).toBeNull();
  expect(verifiedAccount(item, [{ ...a, currency: "USD" }, { ...b, isArchived: true }])).toBeNull();
  expect(verifiedAccount(item, [a, { ...b, name: "Карта 5555" }])).toBe("a");
  expect(verifiedAccount({ ...item, card: null }, [a, b])).toBeNull();
  const first = { ...item, review: false };
  const second = { ...first, id: "m", at: first.at + 5000 };
  const both = mergeSuggestions([first], [second], Date.now());
  expect(both).toHaveLength(2);
  expect(both.every(x => x.review)).toBe(true);
});

it("при единственном счёте показывает и записывает точную сумму, сохраняет подсказку при ошибке", async () => {
  state.review = false;
  state.amount = 149.9;
  write.mockClear();
  post.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ id: "saved" });
  render(<I18nProvider><BankSuggestionsCard currency="RUB" /></I18nProvider>);
  await screen.findByText("Карта · Кафе");
  expect(screen.getByTestId("bank-suggestion")).toHaveTextContent("149,90");
  await act(async () => fireEvent.click(screen.getByTestId("bank-record")));
  expect(write).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByTestId("bank-record")));
  expect(post).toHaveBeenLastCalledWith("/transactions", expect.objectContaining({ amount: "149.9", expectedCurrency: "RUB" }));
  expect(write).toHaveBeenCalledWith("bank-handled", '["n1"]');
});
