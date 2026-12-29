import { describe, expect, it } from "vitest";
import { createInitialState } from "@/lib/api/local/state";
import { addRealizedEvent } from "@/lib/api/local/investments";
import { rebaseAmounts } from "@/lib/api/local/settings";
import { mergeBooks } from "@/lib/sync/merge";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";

describe("sync safeguards for base amounts and market prices", () => {
  it("preserves both branches until explicit conversion, including on first contact", () => {
    const base = createInitialState();
    const left = structuredClone(base);
    left.plans = [{ month: "2026-03", categoryId: "food", amount: 9000 }];
    const right = structuredClone(base);
    right.currency = "USD";
    const copies = structuredClone([left, right]);
    for (const ancestor of [null, { ...base }]) {
      expect(() => mergeBooks(ancestor, { ...left }, { ...right })).toThrow(MergeBlockedError);
      expect(() => mergeBooks(ancestor, { ...right }, { ...left })).toThrow(MergeBlockedError);
    }
    expect([left, right]).toEqual(copies);
    rebaseAmounts(left, "RUB", "USD", { USD: 90 });
    left.currency = "USD";
    const result = mergeBooks({ ...base }, { ...left }, { ...right }).state;
    expect(result.plans).toEqual([{ month: "2026-03", categoryId: "food", amount: 100 }]);
    expect(result.currency).toBe("USD");
    expect(mergeBooks(null, {}, { ...right }).state.currency).toBe("USD");
  });

  it.each([[150, 150], [100, 150], [150, 100]])(
    "replays both sales without reverting quotes (%s, %s)",
    (first, second) => {
      const base = createInitialState();
      const ticker = "SBER";
      base.investments.portfolio = [{
        ticker, name: "Test", sector: "Test", risk: "LOW", share: 100,
        currentPrice: 100, currentValue: 500, pnl: 0, quantity: 5, averageBuyPrice: 100,
        lots: [{ date: "2025-01-02", quantity: 5, price: 100 }]
      }];
      const sell = (price: number, date: string) => {
        const state = structuredClone(base);
        state.investments.portfolio[0].currentPrice = price;
        addRealizedEvent(state, { ticker, type: "SELL", date, quantity: 1, sellPrice: 140 });
        return { ...state };
      };
      const left = sell(first, "2025-02-01");
      const right = sell(second, "2025-02-02");
      const { state } = mergeBooks({ ...base }, left, right);
      expect(state.investments).toMatchObject({
        portfolio: [{ quantity: 3, currentPrice: 150, currentValue: 450, pnl: 150 }]
      });
    }
  );
});
