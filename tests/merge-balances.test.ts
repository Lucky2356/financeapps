import { describe, expect, it } from "vitest";

import { mergeBooks } from "@/lib/sync/merge";

const card = { id: "card", currency: "RUB" };
const expense = (id: string, amount = 500) => ({ id, account: card, type: "EXPENSE", amount });
const base = { accounts: [{ ...card, balance: 10000 }], transactions: [] };
const spend = (...ids: string[]) => ({
  accounts: [{ ...card, balance: 10000 - ids.length * 500 }],
  transactions: ids.map((id) => expense(id))
});

describe("сверка остатков с движениями при слиянии", () => {
  it("валютные взносы на двух устройствах сохраняют обе стороны движения", () => {
    const book = (id?: string) => ({
      currency: "RUB",
      accounts: [{ ...card, currency: "USD", balance: id ? 90 : 100 }],
      goals: [{ id: "g", currentAmount: id ? 900 : 0 }],
      goalMovements: id
        ? [{ id, goalId: "g", accountId: "card", amount: 900, accountDelta: -10, accountCurrency: "USD" }]
        : []
    });
    const merged = mergeBooks(book(), book("a"), book("b")).state;
    expect(merged.accounts).toEqual([{ ...card, currency: "USD", balance: 80 }]);
    expect(merged.goals).toEqual([{ id: "g", currentAmount: 1800 }]);
  });

  it("две разные траты по 500 и повторный обмен", () => {
    const pc = spend("a");
    const phone = spend("b");
    const result = mergeBooks(base, pc, phone);
    expect(result.state.accounts).toEqual([{ ...card, balance: 9000 }]);
    expect(result.state.transactions).toHaveLength(2);
    expect(result.conflicts).toEqual([]);
    expect(mergeBooks(base, phone, pc).state.accounts).toEqual(result.state.accounts);
    expect(mergeBooks(base, pc, result.state).differs).toBe(false);
  });

  it("общую операцию учитываем один раз, даже с разными новыми тратами", () => {
    expect(mergeBooks(base, spend("a"), spend("a")).state.accounts).toEqual(spend("a").accounts);
    const result = mergeBooks(base, spend("a", "b"), spend("a", "c"));
    expect(result.state.accounts).toEqual([{ ...card, balance: 8500 }]);
  });

  it("две независимые пары перевода двигают оба счёта", () => {
    const move = (id: string) => ({
      accounts: [{ ...card, balance: 9500 }, { id: "cash", balance: 500 }],
      transactions: [
        { ...expense(id), transferId: id },
        { id: id + "+", account: { id: "cash" }, type: "INCOME", amount: 500, transferId: id }
      ]
    });
    const before = { accounts: [...base.accounts, { id: "cash", balance: 0 }] };
    expect(mergeBooks(before, move("a"), move("b")).state.accounts).toEqual([
      { ...card, balance: 9000 },
      { id: "cash", balance: 1000 }
    ]);
  });

  it("пополнения цели и платежи по долгу сверяются в своих единицах", () => {
    const book = (id?: string) => ({
      currency: "RUB",
      accounts: [{ ...card, balance: id ? 9400 : 10000 }],
      goals: [{ id: "g", currentAmount: id ? 100 : 0 }],
      liabilities: [{ id: "d", balance: id ? 95 : 100, currency: "USD" }],
      goalMovements: id ? [{ id, goalId: "g", accountId: "card", amount: 100 }] : [],
      transactions: id ? [{ ...expense(id), liabilityId: "d", debtApplied: 5 }] : []
    });
    const { state } = mergeBooks(book(), book("a"), book("b"));
    expect(state.accounts).toEqual([{ ...card, balance: 8800 }]);
    expect(state.goals).toEqual([{ id: "g", currentAmount: 200 }]);
    expect(state.liabilities).toEqual([{ id: "d", balance: 90, currency: "USD" }]);
  });

  it("одинаковые доходы с копейками и одинаковые удаления", () => {
    const income = (id: string) => ({
      accounts: [{ ...card, balance: 10000.29 }],
      transactions: [{ ...expense(id, 0.29), type: "INCOME" }]
    });
    const merged = mergeBooks(base, income("a"), income("b")).state;
    expect(merged.accounts).toEqual([{ ...card, balance: 10000.58 }]);
    const afterDelete = mergeBooks(merged, income("a"), income("a"));
    expect(afterDelete.state.accounts).toEqual(income("a").accounts);
  });

  it("одинаковая ручная правка остатка без операций не удваивается", () => {
    const manual = { accounts: spend("a").accounts };
    expect(mergeBooks(base, manual, manual).state.accounts).toEqual(manual.accounts);
  });
});

it("сверяет списания за бумаги и не удваивает общий платёж", () => {
  const snapshot = (ids: string[]) => ({
    accounts: [{ ...card, balance: 10000 - ids.length * 1000 }],
    investments: { purchaseDebits: ids.map(id => ({ id, accountId: card.id, amount: 1000 })) }
  });
  const result = mergeBooks(snapshot([]), snapshot(["a", "b"]), snapshot(["a", "c"])).state;
  expect(result.accounts).toEqual([{ ...card, balance: 7000 }]);
});
