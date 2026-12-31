// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ExchangeField } from "@/components/quick-add-fab/exchange-field";
import { useQuickAddForm } from "@/components/quick-add-fab/use-quick-add-form";
import { useQuickAddOpen } from "@/components/quick-add-fab/use-quick-add-open";
import { useQuickAddDraft } from "@/components/quick-add-fab/use-quick-add-draft";
import { useQuickAddSuggestions } from "@/components/quick-add-fab/use-quick-add-suggestions";
import { I18nProvider, useI18n } from "@/lib/i18n/context";
import { DRAFT_KEY, readDraft } from "@/lib/transactions/quick-draft";

const { refs, saved } = vi.hoisted(() => ({
  refs: {
    accounts: [
      { id: "card", name: "Card", currency: "RUB" },
      { id: "cash", name: "Cash", currency: "USD" },
      { id: "other", name: "Other", currency: "USD" }
    ],
    categories: [{ id: "food", kind: "EXPENSE", label: "Продукты" }],
    currencyRates: { USD: 100 }
  },
  saved: { raw: "" }
}));
vi.mock("@/lib/storage/mine", () => ({
  DEFAULT_ACCOUNT_KEY: "default", LAST_ACCOUNT_KEY: "last",
  readMine: (key: string) => key === DRAFT_KEY ? saved.raw : null,
  writeMine: (key: string, value: string) => { if (key === DRAFT_KEY) saved.raw = value; },
  removeMine: (key: string) => { if (key === DRAFT_KEY) saved.raw = ""; }
}));
vi.mock("@/lib/storage/private-extras", () => ({ flushExtras: async () => undefined }));
vi.mock("@/hooks/use-api-page-data", () => ({
  useApiPageData: () => ({ data: refs, setData: vi.fn() })
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: async (path: string) => {
    if (path === "/import") return refs;
    if (path.startsWith("/transactions")) return {
      rules: [],
      transactions: [{ type: "EXPENSE", account: refs.accounts[0], category: refs.categories[0] }]
    };
    return null;
  } }
}));

beforeEach(() => localStorage.setItem("app-locale", "ru"));

async function open(overrides: object = {}) {
  saved.raw = JSON.stringify({
    v: 1, savedAt: Date.now(), type: "TRANSFER", amount: "9000",
    accountId: "card", toAccountId: "cash",
    pair: JSON.stringify(["TRANSFER", "card", "cash", "RUB", "USD"]), rate: "90",
    ...overrides
  });
  const { result } = renderHook(() => {
    const form = useQuickAddForm({ accounts: [], categories: [] });
    const { t } = useI18n();
    return { form, ...useQuickAddOpen({ form, t }), ...useQuickAddSuggestions(form),
      draft: useQuickAddDraft(form, false) };
  }, { wrapper: I18nProvider });
  await act(() => result.current.openDialog());
  return result;
}

it("keeps the original rate on a transfer → expense → transfer round trip", async () => {
  const result = await open({ accountCurrency: "RUB", toAccountCurrency: "USD" });
  const view = render(<ExchangeField form={result.current.form} />, { wrapper: I18nProvider });
  act(() => result.current.form.changeType("EXPENSE"));
  view.rerender(<ExchangeField form={result.current.form} />);
  expect(result.current.form.toAccountId).toBe("");
  expect(screen.queryByLabelText("Курс")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("Курс из черновика не применён");
  act(() => result.current.form.changeType("TRANSFER"));
  view.rerender(<ExchangeField form={result.current.form} />);
  expect(result.current.form.toAccountId).toBe("cash");
  expect(screen.getByLabelText("Курс")).toHaveValue("90");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("saves a rate-only draft with an automatic destination but not an untouched transfer", async () => {
  const third = refs.accounts.pop()!;
  try {
    const result = await open({ amount: "", toAccountId: undefined, pair: undefined, rate: undefined });
    act(() => result.current.form.changeType("TRANSFER"));
    await act(() => result.current.draft.closeWithDraft());
    expect(saved.raw).toBe("");
    await act(() => result.current.openDialog({ type: "TRANSFER" }));
    const view = render(<ExchangeField form={result.current.form} />, { wrapper: I18nProvider });
    fireEvent.change(screen.getByLabelText("Курс"), { target: { value: "92,75" } });
    await act(() => result.current.draft.closeWithDraft());
    expect(readDraft(saved.raw, Date.now())).toMatchObject({
      amount: "", rate: "92,75", accountId: "card", toAccountId: "cash", toAccountCurrency: "USD"
    });
    await act(() => result.current.openDialog());
    view.rerender(<ExchangeField form={result.current.form} />);
    expect(screen.getByLabelText("Курс")).toHaveValue("92,75");
    await act(() => result.current.draft.startOver());
    expect(saved.raw).toBe("");
    expect(result.current.form.rateOverride).toBeNull();
  } finally {
    refs.accounts.push(third);
  }
});

it("keeps a legacy draft rate only for its exact account and currency pair", async () => {
  const result = await open();
  expect(result.current.form.accountId).toBe("");
  expect(result.current.form.toAccountId).toBe("");
  act(() => {
    result.current.form.setAccountId("card");
    result.current.form.setToAccountId("other");
  });
  const view = render(<ExchangeField form={result.current.form} />, { wrapper: I18nProvider });
  expect(screen.getByLabelText("Курс")).not.toHaveValue("90");
  expect(screen.getByRole("alert")).toHaveTextContent("Курс из черновика");
  act(() => result.current.form.setToAccountId("cash"));
  view.rerender(<ExchangeField form={result.current.form} />);
  expect(screen.getByLabelText("Курс")).toHaveValue("90");
  expect(screen.getByText(/100[,.]00 USD/)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("does not reuse the previous rate when the same account changed currency", async () => {
  const result = await open({ pair: JSON.stringify(["TRANSFER", "card", "cash", "RUB", "EUR"]) });
  act(() => {
    result.current.form.setAccountId("card");
    result.current.form.setToAccountId("cash");
  });
  render(<ExchangeField form={result.current.form} />, { wrapper: I18nProvider });
  expect(screen.getByLabelText("Курс")).not.toHaveValue("90");
  expect(screen.getByRole("alert")).toHaveTextContent("Курс из черновика");
});

it("clears confirmation on amount and rate changes", async () => {
  const result = await open({ accountCurrency: "RUB", toAccountCurrency: "USD", reviewCurrency: "RUB" });
  const view = render(<ExchangeField form={result.current.form} />, { wrapper: I18nProvider });
  const check = () => screen.getByRole("checkbox");
  fireEvent.click(check());
  expect(check()).toBeChecked();
  act(() => result.current.form.setAmount("9100"));
  view.rerender(<ExchangeField form={result.current.form} />);
  expect(check()).not.toBeChecked();
  fireEvent.click(check());
  fireEvent.change(screen.getByLabelText("Курс"), { target: { value: "91" } });
  view.rerender(<ExchangeField form={result.current.form} />);
  expect(screen.getByLabelText("Курс")).toHaveValue("91");
  expect(check()).not.toBeChecked();
});

it("does not substitute the previous expense for a deleted primary category", async () => {
  const result = await open({ type: "EXPENSE", categoryId: "deleted", accountCurrency: "RUB",
    pair: undefined, rate: undefined, splitParts: [{ categoryId: "food", amount: "400" }] });
  expect(result.current.form.categoryId).toBe("");
  expect(result.current.form.splitParts[0].categoryId).toBe("food");
  act(() => result.current.onDescriptionChange("Продукты"));
  expect(result.current.form.categoryId).toBe("");
  act(() => result.current.form.pickCategory("food"));
  expect(result.current.form.categoryId).toBe("food");
});
