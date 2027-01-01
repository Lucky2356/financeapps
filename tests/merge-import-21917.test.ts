import { describe, expect, it } from "vitest";
import { mergeBooks } from "@/lib/sync/merge";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { parseImportedAmount } from "@/services/import/CsvParsing";

function fixture(kind: "transfer" | "legacy" | "split") {
  const split = kind === "split";
  const group = split ? { splitGroupId: "g" } :
    kind === "legacy" ? { description: "[transfer:g]" } : { transferId: "g" };
  const transactions = (split ? [200, 200, 100] : [500, 500]).map((amount, index) => ({
    id: String(index),
    account: { id: split || index === 0 ? "a" : "b" },
    type: !split && index ? "INCOME" : "EXPENSE",
    amount, ...group, updatedAt: "2026-01-01"
  }));
  const accounts = [{ id: "a", balance: 500 }, { id: "b", balance: split ? 0 : 500 }];
  const base = { transactions, accounts };
  const edited = { accounts, transactions: transactions.map((row, i) => i ? row : {
    ...row, description: kind === "legacy" ? "edit [transfer:g]" : "edit", updatedAt: "2026-01-03"
  }) };
  const deleted = {
    accounts: [{ id: "a", balance: 1000 }, { id: "b", balance: 0 }],
    transactions: [],
    deletions: transactions.map(row => ({ collection: "transactions", key: row.id, deletedAt: "2026-01-02" }))
  };
  return { base, edited, deleted };
}

describe.each(["transfer", "legacy", "split"] as const)("atomic %s", kind => {
  it("blocks deletion against an edit in either order without touching either book", () => {
    const data = fixture(kind);
    const before = structuredClone(data);
    const { base, edited, deleted } = data;
    for (const prior of [base, null]) {
      expect(() => mergeBooks(prior, edited, deleted)).toThrow(MergeBlockedError);
      expect(() => mergeBooks(prior, deleted, edited)).toThrow(MergeBlockedError);
    }
    expect(data).toEqual(before);
  });
  it("accepts a complete deletion against an unchanged group and restores balances", () => {
    const { base, deleted } = fixture(kind);
    for (const [left, right] of [[base, deleted], [deleted, base]]) {
      const { state } = mergeBooks(base, left, right);
      expect(state.transactions).toEqual([]);
      expect(state.accounts).toEqual(deleted.accounts);
    }
  });
  it("does not commit a partial deletion even with two surviving split rows", () => {
    const { base } = fixture(kind);
    const partial = { ...base, transactions: base.transactions.slice(1) };
    expect(() => mergeBooks(base, base, partial)).toThrow(MergeBlockedError);
    expect(() => mergeBooks(base, partial, base)).toThrow(MergeBlockedError);
  });
});

it("blocks financial conflicts even when both transfer rows would initially win together", () => {
  const { base } = fixture("transfer");
  function change(amount: number, updatedAt: string) {
    return {
      accounts: [{ id: "a", balance: 1000 - amount }, { id: "b", balance: amount }],
      transactions: base.transactions.map(row => ({ ...row, amount, updatedAt }))
    };
  }
  const local = change(700, "2026-01-02");
  const remote = change(300, "2026-01-03");
  expect(() => mergeBooks(base, local, remote)).toThrow(MergeBlockedError);
  expect(() => mergeBooks(base, remote, local)).toThrow(MergeBlockedError);
});

it("allows a complete transfer update against an unchanged group", () => {
  const { base } = fixture("transfer");
  const updated = {
    accounts: [{ id: "a", balance: 300 }, { id: "b", balance: 700 }],
    transactions: base.transactions.map(row => ({ ...row, amount: 700, updatedAt: "2026-01-02" }))
  };
  for (const [left, right] of [[base, updated], [updated, base]]) {
    const { state } = mergeBooks(base, left, right);
    expect(state.transactions).toEqual(updated.transactions);
    expect(state.accounts).toEqual(updated.accounts);
  }
});

it.each([
  ["100DR", -100], ["100dr", -100], ["100 CR", 100], ["(.50)", -0.5], [",05", 0.05],
  ["1200 300", null], ["12.50 100", null], ["1 234 567,89", 1234567.89],
  ["100 AMD", 100], ["12 345,67 DR", -12345.67], ["1 234,56 руб.", 1234.56],
  ["-1\u202f234.50", -1234.50], ["(.500)", -0.5], ["1234 300 000", null]
] as const)("parses %s with its actual sign and scale", (input, expected) => {
  expect(parseImportedAmount(input)).toBe(expected);
});
