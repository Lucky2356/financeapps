// Dividend income tracking. Summarizes realized dividend payments (from the
// investment events journal) into an annual income figure, and orders the
// upcoming expected payouts. The caller supplies amounts in one currency.

import { subMonths } from "date-fns";
import { roundMoney } from "@/lib/utils";
import type { PortfolioRow, RealizedInvestmentEvent } from "@/types/finance";
import { todayDay } from "@/lib/transactions/date";

export type DividendEvent = {
  type: string;
  date: string;
  amount: number;
  ticker: string;
};

export type ExpectedDividendLike = {
  id: string;
  ticker: string;
  name: string;
  date: string;
  amount: number;
  currency: string;
};

export type DividendYear = { year: number; total: number };

export type DividendIncomeSummary = {
  byYear: DividendYear[];
  total: number;
  lastTwelveMonths: number;
};

export function summarizeDividendIncome(
  events: readonly DividendEvent[],
  now: Date = new Date()
): DividendIncomeSummary {
  const today = todayDay(now);
  const dividends = events.filter(
    (event) => event.type === "DIVIDEND" && event.date.slice(0, 10) <= today
  );
  const byYearMap = new Map<number, number>();
  let total = 0;
  let lastTwelveMonths = 0;
  // Trailing twelve calendar months, open on the left and closed today.
  const cutoff = todayDay(subMonths(now, 12));

  for (const event of dividends) {
    const amount = Math.abs(event.amount);
    const year = Number(event.date.slice(0, 4));
    if (!Number.isNaN(year)) byYearMap.set(year, (byYearMap.get(year) ?? 0) + amount);
    total += amount;
    if (event.date.slice(0, 10) > cutoff) lastTwelveMonths += amount;
  }

  const byYear = [...byYearMap.entries()]
    .map(([year, value]) => ({ year, total: roundMoney(value) }))
    .sort((a, b) => b.year - a.year);

  return { byYear, total: roundMoney(total), lastTwelveMonths: roundMoney(lastTwelveMonths) };
}

// Expected dividends still in the future (or today), earliest first.
export function upcomingDividends(
  expected: ExpectedDividendLike[],
  now: Date = new Date()
): ExpectedDividendLike[] {
  const today = todayDay(now);
  return expected
    .filter((dividend) => dividend.date.slice(0, 10) >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Estimate the position on the payout date from dated lots that are
// still held, plus any lots sold since. An undated holding is an estimate.
export function payoutQuantity(
  position: PortfolioRow,
  events: readonly RealizedInvestmentEvent[],
  day: string
) {
  const owned = (lots: PortfolioRow["lots"], fallback: number) =>
    lots?.length ? lots.reduce((n, lot) => n + (lot.date <= day ? lot.quantity : 0), 0) : fallback;
  let quantity = owned(position.lots, position.quantity);
  for (const sale of events) {
    if (
      sale.type === "SELL" &&
      sale.ticker === position.ticker &&
      sale.date.slice(0, 10) > day &&
      sale.soldFrom &&
      !sale.soldFrom.outsidePortfolio
    )
      quantity += owned(sale.soldFrom.lots, sale.quantity);
  }
  return Number(quantity.toFixed(6));
}

type PayoutDate = { ticker: string; date: string };

// A journal entry can settle just one coupon. Prefer the closest eligible
// record date. Keep the original display order and ignore future entries.
export function unmatchedPayouts<T extends PayoutDate>(
  payouts: readonly T[],
  received: readonly (PayoutDate & { payoutDate?: string })[],
  today: string
): T[] {
  const matched = new Set<number>();
  const paid = received
    .filter((e) => e.date.slice(0, 10) <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  // Explicit confirmations take precedence over inferred legacy matches,
  // even when a broker paid after a more recent coupon date.
  for (const event of paid) {
    if (!event.payoutDate) continue;
    const index = payouts.findIndex(
      (p) => p.ticker === event.ticker && p.date === event.payoutDate
    );
    if (index >= 0) matched.add(index);
  }
  for (const event of paid) {
    if (event.payoutDate) continue;
    const day = event.date.slice(0, 10);
    for (let i = payouts.length - 1; i >= 0; i--) {
      const item = payouts[i];
      if (matched.has(i) || item.ticker !== event.ticker || item.date > day) continue;
      if (Date.parse(day) - Date.parse(item.date) <= 60 * 86400000) matched.add(i);
      break;
    }
  }
  return payouts.filter((_, index) => !matched.has(index));
}
