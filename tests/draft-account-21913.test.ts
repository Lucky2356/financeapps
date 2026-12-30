import { describe, expect, it } from "vitest";
import { draftAccounts, encodeDraft, readDraft, type QuickDraft } from "@/lib/transactions/quick-draft";

const draft: QuickDraft = {
  v: 1, savedAt: 123, type: "EXPENSE", amount: "777", categoryId: "food",
  description: "", tags: "", accountId: "card", accountCurrency: "RUB",
  date: "2026-12-30", splitParts: [{ categoryId: "other", amount: "123" }]
};
const card = { id: "card", currency: "RUB" };
const cash = { id: "cash", currency: "USD" };
const restore = (value: QuickDraft) => readDraft(encodeDraft(value), 123)!;

describe("draft account review", () => {
  it.each([
    [cash],
    [cash, { ...card, isArchived: true }],
    [cash, { ...card, currency: "USD" }]
  ].map(accounts => ({ accounts })))("never relabels a split expense $accounts", ({ accounts }) => {
    const saved = restore(draft);
    expect(saved.splitParts).toEqual(draft.splitParts);
    expect(draftAccounts(saved, accounts)).toMatchObject({
      accountId: "", entryCurrency: "RUB", reviewCurrency: "RUB"
    });
  });
  it("preserves explicit entry currency and confirmation across a second close", () => {
    const saved = restore({ ...draft, entryCurrency: "EUR", type: "INCOME" });
    expect(draftAccounts(saved, [cash]).reviewCurrency).toBe("EUR");
    const reopened = restore({ ...saved, accountId: "cash", accountCurrency: "USD", reviewCurrency: "EUR" });
    expect(draftAccounts(reopened, [cash])).toMatchObject({ accountId: "cash", entryCurrency: "EUR", reviewCurrency: "EUR" });
  });
  it("requires explicit selection for an old draft with unknown currency", () => {
    expect(draftAccounts(restore({ ...draft, accountCurrency: undefined }), [cash, card]))
      .toMatchObject({ accountId: "", reviewCurrency: "" });
  });
  it("does not substitute the only other account after a transfer endpoint changes", () => {
    const transfer = restore({ ...draft, type: "TRANSFER", toAccountId: "cash", toAccountCurrency: "USD" });
    expect(draftAccounts(transfer, [card, cash])).toMatchObject({
      accountId: "card", toAccountId: "cash", reviewCurrency: null
    });
    for (const list of [[card, { ...cash, id: "other" }], [card, { ...cash, currency: "GBP" }], [cash]]) {
      expect(draftAccounts(transfer, list)).toMatchObject({
        accountId: "", toAccountId: "", reviewCurrency: "RUB"
      });
    }
  });
});
