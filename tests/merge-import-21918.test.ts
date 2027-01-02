import { describe, expect, it } from "vitest";
import { mergeBooks } from "@/lib/sync/merge";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { parseImportedAmount } from "@/services/import/CsvParsing";

const initial = [200, 200, 100];
function split(parts: number[], time: string) {
  return {
    accounts: [{ id: "cash", balance: 500, currency: "RUB" }],
    transactions: parts.map((amount, index) => ({
      id: String(index), splitGroupId: "g", type: "EXPENSE", amount, account: { id: "cash" },
      updatedAt: initial[index] === amount ? "2026-01-01" : time
    }))
  };
}

describe("parallel changes to a 500 RUB receipt", () => {
  const base = split(initial, "2026-01-01");
  const versions = [[100, 300, 100], [250, 200, 50], [200, 100, 200]];
  for (let first = 50; first <= 300; first += 50) {
    for (let second = 50; second <= 400 - first; second += 50) {
      const last = 500 - first - second;
      if (first !== 200 && second !== 200 && last !== 100) versions.push([first, second, last]);
    }
  }
  it("never recombines concurrent allocations, regardless of timestamp or argument order", () => {
    for (const a of versions) for (const b of versions) {
      if (a === b) continue;
      const left = split(a, "2026-01-02");
      const right = split(b, "2026-01-03");
      for (const prior of [base, null]) {
        expect(() => mergeBooks(prior, left, right)).toThrow(MergeBlockedError);
        expect(() => mergeBooks(prior, right, left)).toThrow(MergeBlockedError);
      }
    }
  });
  it("does not block a single edit or two identical edits", () => {
    for (const amounts of versions) {
      const edited = split(amounts, "2026-01-02");
      for (const other of [base, split(amounts, "2026-01-03")]) {
        const { state } = mergeBooks(base, edited, other);
        expect((state.transactions as { amount: number }[]).map(row => row.amount)).toEqual(amounts);
        expect(state.accounts).toEqual(base.accounts);
      }
    }
  });
  it("blocks independent changes to different parts of the same receipt", () => {
    expect(() => mergeBooks(base, split([100, 200, 100], "2026-01-02"),
      split([200, 350, 100], "2026-01-03"))).toThrow(MergeBlockedError);
  });
});

it("rejects a mismatched single-currency pair but permits an exchange", () => {
  const book = {
    accounts: [{ id: "a", balance: 500, currency: "RUB" }, { id: "b", balance: 5, currency: "RUB" }],
    transactions: [
      { id: "1", transferId: "t", account: { id: "a" }, type: "EXPENSE", amount: 500 },
      { id: "2", transferId: "t", account: { id: "b" }, type: "INCOME", amount: 5 }
    ]
  };
  expect(() => mergeBooks(book, book, book)).toThrow(MergeBlockedError);
  book.accounts[1].currency = "USD";
  expect(mergeBooks(book, book, book).state.transactions).toEqual(book.transactions);
});

it.each([
  ["руб.100", 100], ["р. 100", 100], ["руб.0,05", 0.05], ["руб. 1 200,56", 1200.56],
  ["(.50)", -0.5], ["USD .50", 0.5], ["USD 1E3", 1000], ["USD -1,25E+2", -125],
  ["(USD 1E3)", -1000], ["руб.1,2E3", 1200], ["1e3 DR", -1000], ["USD 1E3 25", null],
  ["USD 1E3-20", null], ["1E999", null], ["1.2e3.5", null]
] as const)("reads %s without changing its magnitude", (input, expected) => {
  expect(parseImportedAmount(input)).toBe(expected);
});

it("validates the historical quote for merged transfers in either order", () => {
  const book = {
    accounts: [{ id: "a", balance: 500, currency: "RUB" }, { id: "b", balance: 5, currency: "USD" }],
    transactions: [
      { id: "1", transferId: "t", account: { id: "a" }, type: "EXPENSE", amount: 500, transferRate: 100 },
      { id: "2", transferId: "t", account: { id: "b" }, type: "INCOME", amount: 5, transferRate: 100 }
    ]
  };
  expect(() => mergeBooks(book, book, book)).not.toThrow();
  book.transactions[1].amount = 50;
  expect(() => mergeBooks(book, book, book)).toThrow(MergeBlockedError);
  book.transactions.reverse();
  expect(() => mergeBooks(book, book, book)).toThrow(MergeBlockedError);
});

it.each(["12,34,56", "1,50 млн ₽", "1.5 million USD", "12,34.56", "1..000", "10 тыс. руб."])("rejects ambiguous amount %s", value => {
  expect(parseImportedAmount(value)).toBeNull();
});
