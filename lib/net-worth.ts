// Net-worth helpers for LocalApiClient.
//
// The trend prefers persisted daily snapshots (plan B7) — real net worth on a
// given day, incl. portfolio market value — and falls back to flow-reconstruction
// for months before snapshots existed (net worth at a past month-end = current
// net worth minus the net flow after it). So history is accurate going forward
// and still populated retroactively.

import type { NetWorthBreakdown, NetWorthPoint } from "@/types/finance";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/catalog";
import { intlLocale } from "@/lib/i18n/display-locale";
import { isDataLabel } from "@/lib/i18n/data-text";
import { isoDay, snapshotAsOf, type NetWorthSnapshot } from "@/lib/net-worth-snapshots";
import { dayAsLocalDate } from "@/lib/transactions/date";
import { roundMoney } from "@/lib/utils";

// Net worth split into its components for the dashboard breakdown. Same inputs
// as computeNetWorth, so the parts always sum to the headline net worth.
export function buildNetWorthBreakdown(parts: {
  totalBalance: number;
  portfolioValue?: number;
  goalSavings?: number;
  liabilitiesTotal?: number;
}): NetWorthBreakdown {
  return {
    liquid: roundMoney(parts.totalBalance),
    portfolio: roundMoney(parts.portfolioValue ?? 0),
    goals: roundMoney(parts.goalSavings ?? 0),
    debts: roundMoney(parts.liabilitiesTotal ?? 0)
  };
}

// Single net-worth formula shared by web (data.ts) and desktop (LocalApiClient):
// liquid balances + portfolio value + money saved in goals − outstanding debts.
export function computeNetWorth(parts: {
  totalBalance: number;
  portfolioValue?: number;
  goalSavings?: number;
  liabilitiesTotal?: number;
}): number {
  return roundMoney(
    parts.totalBalance +
      (parts.portfolioValue ?? 0) +
      (parts.goalSavings ?? 0) -
      (parts.liabilitiesTotal ?? 0)
  );
}

export type NetWorthFlowTx = {
  date: string | Date;
  type: string;
  amount: number;
  category?: { label?: string | null } | null;
  /** Set on a debt payment, which leaves net worth where it was. */
  liabilityId?: string;
};

// Goal deposits are recorded as an expense in this category but do not change
// net worth (money just moves from a balance into a goal), so they are skipped.
// Узнаётся под любым из имён — «Накопления» или «Savings», на каком бы языке
// её ни завели.
const SAVINGS_CATEGORY_KEY = "data.cat.savings";

export function buildNetWorthTrend(params: {
  currentNetWorth: number;
  transactions: NetWorthFlowTx[];
  snapshots?: NetWorthSnapshot[];
  now?: Date;
  monthsBack?: number;
  /** Язык подписей месяцев на графике. */
  locale?: Locale;
}): NetWorthPoint[] {
  const now = params.now ?? new Date();
  const monthsBack = params.monthsBack ?? 6;
  const snapshots = params.snapshots ?? [];

  // Net-worth-affecting flows: income (+) and expense (−). Transfers are stored
  // as paired EXPENSE+INCOME and cancel out; goal-deposit expenses are excluded.
  const endMonth = now.getFullYear() * 12 + now.getMonth();
  const flows = Array<number>(Math.max(0, monthsBack)).fill(0);
  let lastDate: string | undefined;
  let back = 0;
  for (const tx of params.transactions) {
    // A debt payment takes money off an account and takes the same amount off
    // what is owed, so net worth does not move. Counted as plain spending, it
    // made every earlier point higher than it really was — the chart of someone
    // paying off a loan sloped downwards while they were getting richer.
    if (tx.liabilityId || (tx.type !== "INCOME" && tx.type !== "EXPENSE")) continue;
    // День операции — местный (dayAsLocalDate): хранится UTC-полночью, и в
    // Нью-Йорке `new Date("2026-10-01T00:00:00.000Z")` — вечер 30 сентября.
    // Зарплата 1-го уходила в сентябрь, и точка сентября уже её включала.
    if (typeof tx.date !== "string" || tx.date !== lastDate) {
      const date = dayAsLocalDate(tx.date);
      lastDate = typeof tx.date === "string" ? tx.date : undefined;
      back = Math.max(0, endMonth - (date.getFullYear() * 12 + date.getMonth()) + 1);
    }
    // Future movements affect every point, current-month movements only
    // earlier points. Older history contributes to none of the snapshots.
    if (!(back < monthsBack) || isDataLabel(tx.category?.label, SAVINGS_CATEGORY_KEY)) continue;
    flows[back] += tx.type === "INCOME" ? tx.amount : -tx.amount;
  }
  for (let i = 1; i < flows.length; i++) flows[i] += flows[i - 1];

  const points: NetWorthPoint[] = [];
  for (let i = monthsBack - 1; i >= 0; i--) {
    const monthEndDate = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59, 999);
    // Prefer a real captured snapshot at/before this month-end; otherwise fall
    // back to the flow-reconstructed value (months before snapshots existed).
    // Only a snapshot taken IN this month says what this month ended with. Any
    // older one was accepted before, so a single reading in January was
    // repeated as the answer for February through July — a flat line where the
    // reconstruction had the real curve.
    const monthStart = isoDay(new Date(monthEndDate.getFullYear(), monthEndDate.getMonth(), 1));
    const candidate = snapshotAsOf(snapshots, isoDay(monthEndDate));
    const snapshot = candidate && candidate.date >= monthStart ? candidate : null;
    const flowAfter = flows[i];
    points.push({
      month: monthEndDate.toLocaleDateString(intlLocale(params.locale ?? DEFAULT_LOCALE), {
        month: "short"
      }),
      value: snapshot
        ? snapshot.value
        : Math.round((params.currentNetWorth - flowAfter) * 100) / 100
    });
  }
  return points;
}
