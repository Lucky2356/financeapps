// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { renderWithConfirm } from "./ui-helpers";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RecurringTransactionsPageData } from "@/lib/data";

const { apiClientMock } = vi.hoisted(() => ({
  apiClientMock: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
}));
vi.mock("@/lib/api/client", () => ({ apiClient: apiClientMock }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/recurring"
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }
}));

import { RecurringManager } from "@/components/recurring/recurring-manager";

const baseData: RecurringTransactionsPageData = {
  source: "database",
  recurringTransactions: [],
  accounts: [{ id: "acc-1", name: "Карта", type: "Дебетовая", balance: 1000, currency: "RUB" }],
  categories: [
    { id: "cat-food", label: "Продукты", kind: "EXPENSE", color: "#22c55e" },
    { id: "cat-transport", label: "Транспорт", kind: "EXPENSE", color: "#f97316" },
    { id: "cat-salary", label: "Зарплата", kind: "INCOME", color: "#3b82f6" }
  ],
  budgetHints: [
    { categoryId: "cat-food", amount: 15000 },
    { categoryId: "cat-transport", amount: 5000 }
  ],
  interestAccruals: [],
  debtPayments: [
    {
      id: "debt-1",
      name: "Ипотека",
      amount: 25000,
      dueDate: "2026-08-10T00:00:00.000Z",
      daysUntilNext: 9,
      isDue: false,
      autoPay: true
    }
  ],
  currency: "RUB",
  summary: {
    activeCount: 1,
    dueCount: 0,
    nextSevenDaysAmount: 0,
    monthlyPlannedExpense: 25000,
    monthlyPlannedIncome: 0
  }
};

beforeEach(() => {
  vi.clearAllMocks();
  apiClientMock.get.mockResolvedValue(baseData);
});

describe("planning screen", () => {
  it("lists debt payments coming from the debts page", async () => {
    renderWithConfirm(<RecurringManager data={baseData} />);

    expect(await screen.findByText("Платежи по долгам")).toBeInTheDocument();
    expect(screen.getByText("Ипотека")).toBeInTheDocument();
    // Auto-pay debts are labelled so it is clear which ones post themselves.
    expect(screen.getByText("Списывается автоматически")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /К долгам/ })).toHaveAttribute("href", "/debts");
  });

  it("hides the debts block when no liability has a due day", async () => {
    const withoutDebts = { ...baseData, debtPayments: [] };
    apiClientMock.get.mockResolvedValue(withoutDebts);
    renderWithConfirm(<RecurringManager data={withoutDebts} />);

    expect(await screen.findByText("Плановые операции")).toBeInTheDocument();
    expect(screen.queryByText("Платежи по долгам")).not.toBeInTheDocument();
  });

  it("prefills the template amount from the category budget", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    renderWithConfirm(<RecurringManager data={baseData} />);

    await user.click(await screen.findByRole("button", { name: /Добавить шаблон/ }));

    // The default expense category is "Продукты", whose budget is 15 000.
    const amount = screen.getByRole("spinbutton");
    expect(amount).toHaveValue(15000);
    expect(screen.getByText(/Из бюджета категории/)).toBeInTheDocument();
  });

  it("never overwrites an amount the user typed", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    renderWithConfirm(<RecurringManager data={baseData} />);

    await user.click(await screen.findByRole("button", { name: /Добавить шаблон/ }));
    const amount = screen.getByRole("spinbutton");
    await user.clear(amount);
    await user.type(amount, "9000");

    // Switching to a category with its own budget must keep the typed value.
    const categorySelect = screen.getAllByRole("combobox")[1];
    await user.click(categorySelect);
    await user.click(await screen.findByRole("option", { name: "Транспорт" }));

    expect(screen.getByRole("spinbutton")).toHaveValue(9000);
  });
});

describe("recurring currencies", () => {
  const dollars = { id: "usd", name: "Доллары", type: "CASH", balance: 50, currency: "USD" };
  const page: RecurringTransactionsPageData = {
    ...baseData,
    accounts: [...baseData.accounts, dollars],
    recurringTransactions: [
      {
        id: "template",
        amount: 30,
        baseAmount: 2700,
        type: "EXPENSE",
        frequency: "MONTHLY",
        nextDate: "2026-10-12T00:00:00",
        description: "Coffee",
        isActive: true,
        isDue: false,
        daysUntilNext: 31,
        account: { id: "usd", label: "Доллары" },
        category: { id: "cat-food", label: "Продукты", color: "#222222" }
      }
    ]
  };
  it("shows account currency and base equivalent separately", async () => {
    apiClientMock.get.mockResolvedValue(page);
    renderWithConfirm(<RecurringManager data={page} />);
    expect(await screen.findByText(/30.*\$/)).toBeInTheDocument();
    expect(screen.getByText(/≈.*2\s700.*₽/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Редактировать шаблон" })).toBeEnabled();
  });

  it("does not relabel monthly budget hints or manual drafts in a different currency", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    apiClientMock.get.mockResolvedValue(page);
    renderWithConfirm(<RecurringManager data={page} />);
    await user.click(await screen.findByRole("button", { name: /Добавить шаблон/ }));
    const account = screen.getAllByRole("combobox")[2];
    await user.click(account);
    await user.click(await screen.findByRole("option", { name: /Доллары/ }));
    const amount = screen.getByRole("spinbutton");
    expect(amount).toHaveValue(null);
    await user.type(amount, "55");
    await user.click(account);
    await user.click(await screen.findByRole("option", { name: /Карта/ }));
    expect(amount).toHaveValue(15000);
    await user.click(account);
    await user.click(await screen.findByRole("option", { name: /Доллары/ }));
    expect(amount).toHaveValue(55);
  });
});
