import { describe, expect, it } from "vitest";
import { localStateSchema } from "@/lib/api/local/schemas";
import { mergeBooks } from "@/lib/sync/merge";
import { createInitialState } from "@/lib/api/local/state";
import {
  addRealizedEvent,
  addExpectedDividend,
  investmentTotals,
  NO_MARKET,
  savePosition,
  type InvestmentMarket
} from "@/lib/api/local/investments";
import { buildRealizedTaxReport } from "@/services/InvestmentTaxReportService";
import {
  summarizeDividendIncome,
  unmatchedPayouts,
  payoutQuantity
} from "@/lib/investments/dividends";
import type { MarketSecurity } from "@/services/market/MarketDataService";

const security: MarketSecurity = {
  ticker: "TEST",
  name: "Test",
  assetKind: "BOND",
  risk: "LOW",
  sector: "Debt",
  price: 105,
  accruedInterest: 5,
  changeDay: 0,
  change30d: 0,
  comment: ""
};
const market: InvestmentMarket = {
  byTicker: new Map([[security.ticker, security]]),
  securities: [security],
  history: {}
};
const ticker = security.ticker;
const lot = (date: string, quantity: number, price: number) => ({ date, quantity, price });

describe("investment ledger cross checks", () => {
  it("a series of tiny disposals uses the complete cost of the original lot", () => {
    const state = createInitialState();
    savePosition(state, { ticker, lots: JSON.stringify([lot("2023-02-01", 10, 0.005)]) }, market);
    for (let i = 0; i < 10; i++)
      addRealizedEvent(state, {
        ticker,
        date: "2023-03-01",
        quantity: 1,
        sellPrice: 1,
        type: "SELL"
      });
    expect(state.investments.portfolio).toHaveLength(0);
    expect(investmentTotals(state, []).realized).toBe(9.95);
    expect(buildRealizedTaxReport(state.realizedInvestmentEvents).years[0].realizedGain).toBe(9.95);
  });
  it("keeps clean and dirty bond prices distinct when purchasing offline", () => {
    const state = createInitialState();
    savePosition(state, { ticker, lots: JSON.stringify([lot("2023-01-02", 2, 80)]) }, market);
    const more = savePosition(
      state,
      { ticker, action: "addLot", date: "2023-01-08", quantity: 4, price: 95 },
      NO_MARKET
    );
    expect(more).toMatchObject({ accruedInterest: 5, quantity: 6, currentValue: 630, pnl: 60 });
  });
  it("rejects fractional quantities that cannot be recorded or sold precisely", () => {
    const state = createInitialState();
    expect(() =>
      savePosition(
        state,
        { ticker, lots: JSON.stringify([lot("2023-01-01", 1.0000004, 100)]) },
        market
      )
    ).toThrow();
    expect(state.investments.portfolio).toEqual([]);
  });
  it("treats a future dividend as not yet realized for tax, and uses gross paid amounts", () => {
    const state = createInitialState();
    const paid = addRealizedEvent(state, {
      ticker,
      type: "DIVIDEND",
      date: "2025-01-01",
      amount: 87,
      grossAmount: 100
    });
    const pending = addRealizedEvent(state, {
      ticker,
      type: "DIVIDEND",
      date: "2099-01-01",
      amount: 900
    });
    expect(buildRealizedTaxReport([paid, pending]).totalTax).toBe(13);
    expect(investmentTotals(state, []).dividends).toBe(87);
  });
  it("validates expected payouts before writing anything", () => {
    const state = createInitialState();
    expect(() =>
      addExpectedDividend(state, { ticker, amount: "NaN", date: "2099-05-01" })
    ).toThrow();
    expect(() => addExpectedDividend(state, { ticker, amount: 30, date: "2099-02-30" })).toThrow();
    expect(state.expectedDividends ?? []).toHaveLength(0);
  });
  it("rounds aggregate dividends exactly at a half kopeck", () => {
    expect(
      summarizeDividendIncome([{ ticker, type: "DIVIDEND", date: "2024-01-01", amount: 1.005 }])
        .total
    ).toBe(1.01);
  });
  it("one journal entry can settle only one payout, even if a bond pays monthly", () => {
    const dates = ["2026-01-01", "2026-02-01", "2026-03-01"].map((date) => ({ ticker, date }));
    expect(unmatchedPayouts(dates, [{ ticker, date: "2026-02-03" }], "2026-03-02")).toEqual([
      dates[0],
      dates[2]
    ]);
    expect(unmatchedPayouts(dates, [{ ticker, date: "2026-03-03" }], "2026-03-02")).toEqual(dates);
  });
  it("preserves the original coupon date across serialization and sync with a legacy record", () => {
    const base = createInitialState();
    const mine = structuredClone(base);
    const theirs = structuredClone(base);
    const payment = {
      ticker,
      type: "DIVIDEND",
      amount: 30,
      payoutDate: "2025-01-01",
      date: "2025-03-16"
    };
    addRealizedEvent(mine, payment);
    expect(() => addRealizedEvent(mine, payment)).toThrow();
    addRealizedEvent(theirs, { ticker, type: "DIVIDEND", amount: 40, date: "2025-02-05" });
    const restored = localStateSchema.parse(JSON.parse(JSON.stringify(mine)));
    for (const merged of [
      mergeBooks({ ...base }, { ...restored }, { ...theirs }),
      mergeBooks({ ...base }, { ...theirs }, { ...restored })
    ]) {
      const events = localStateSchema.parse(merged.state).realizedInvestmentEvents;
      expect(events).toHaveLength(2);
      expect(events.some((e) => e.payoutDate === payment.payoutDate)).toBe(true);
      const dates = ["2025-01-01", "2025-02-01", "2025-03-01"].map((date) => ({ ticker, date }));
      expect(unmatchedPayouts(dates, events, "2025-03-30")).toEqual([dates[2]]);
    }
  });
  it("deduplicates calendar confirmations on two independent devices", () => {
    const base = createInitialState();
    const mine = structuredClone(base);
    const theirs = structuredClone(base);
    const payment = {
      ticker,
      type: "DIVIDEND",
      amount: 30,
      payoutDate: "2025-01-01",
      date: "2025-01-06"
    };
    addRealizedEvent(mine, payment);
    addRealizedEvent(theirs, payment);
    const merged = mergeBooks({ ...base }, { ...mine }, { ...theirs });
    expect(localStateSchema.parse(merged.state).realizedInvestmentEvents).toHaveLength(1);
  });
  it("counts purchases and sales in the right period for past payouts", () => {
    const state = createInitialState();
    savePosition(
      state,
      { ticker, lots: JSON.stringify([lot("2024-01-01", 5, 40), lot("2024-02-01", 10, 55)]) },
      market
    );
    addRealizedEvent(state, {
      ticker,
      type: "SELL",
      date: "2024-01-20",
      quantity: 3,
      sellPrice: 70
    });
    const check = (date: string) =>
      payoutQuantity(state.investments.portfolio[0], state.realizedInvestmentEvents, date);
    expect(check("2023-12-01")).toBe(0);
    expect(check("2024-01-10")).toBe(5);
    expect(check("2024-01-30")).toBe(2);
    expect(check("2024-02-02")).toBe(12);
  });
});
