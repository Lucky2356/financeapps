// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { BankSuggestionsCard } from "@/components/bank/bank-suggestions-card";
import { I18nProvider } from "@/lib/i18n/context";
import { setAmountsHidden } from "@/lib/preferences";
import { takeQuickAddRequest } from "@/lib/transactions/quick-add-request";

const { post, source } = vi.hoisted(() => ({
  post: vi.fn(),
  source: "Покупка 500 ₽ в кафе. Комиссия 12 ₽"
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/lib/storage/mine", () => ({
  LAST_ACCOUNT_KEY: "last",
  readMine: (key: string) => key === "bank-suggestions" ? JSON.stringify([{
    id: "n1", app: "Банк", amount: 500, type: "EXPENSE", date: "2026-07-14",
    category: "Кафе", merchant: "Кофейня", at: Date.now(), source, review: true
  }]) : null,
  writeMine: vi.fn()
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
  expect(document.body.innerHTML).not.toContain(source);
  fireEvent.click(screen.getByText("Показать уведомление"));
  expect(screen.getByText(source)).toBeTruthy();
  act(() => setAmountsHidden(true));
  expect(document.body.innerHTML).not.toContain(source);
  expect(screen.queryByText("Показать уведомление")).toBeNull();
  act(() => setAmountsHidden(false));
  expect(document.body.innerHTML).not.toContain(source);
  fireEvent.click(screen.getByText("Проверить"));
  expect(post).not.toHaveBeenCalled();
  const request = takeQuickAddRequest();
  expect(request?.prefill).toMatchObject({ accountId: "a", categoryId: "c", amount: 500 });
  expect(JSON.stringify(request)).not.toContain(source);
});
