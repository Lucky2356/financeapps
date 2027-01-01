// История остатка: сколько лежало на каждом счёте в конце каждого месяца.
//
// Отдельно остатки по дням не хранятся — и не нужны: сегодняшний остаток
// известен, а всё, что с ним случилось, записано операциями. Отматываем назад:
// остаток в конце месяца = сегодняшний минус всё, что пришло после, плюс всё,
// что ушло после. Так история всегда сходится с операциями — ей не с чем
// разойтись.
//
// Цели считаются отдельной строкой: пополнение цели снимает деньги со счёта и
// кладёт их в цель — деньги остаются вашими (см. openingBalances в
// LocalApiClient — та же логика).
//
// Чистые функции: экран и проверки зовут одно и то же.

import { addBooked } from "@/lib/utils";

export type HistoryAccount = {
  id: string;
  name: string;
  type: string;
  currency: string;
  balance: number;
};

/** Движение по счёту в его валюте: плюс — пришло, минус — ушло. */
export type HistoryFlow = { accountId: string; date: string; signed: number };

export type HistoryGoalMovement = { date: string; amount: number };

export type BalanceHistory = {
  /** Месяцы по порядку, YYYY-MM; последний — текущий (остаток на сегодня). */
  months: string[];
  accounts: Array<HistoryAccount & { values: number[] }>;
  /** Сколько лежало в целях на конец месяца. */
  goals: number[];
};

export function monthsBack(current: string, count: number): string[] {
  const [year, month] = current.split("-").map(Number);
  const out: string[] = [];
  for (let step = count - 1; step >= 0; step -= 1) {
    const date = new Date(year, month - 1 - step, 1);
    out.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function afterSnapshot(date: string, month: string, through?: string) {
  return through?.slice(0, 7) === month
    ? date.slice(0, 10) > through
    : date.slice(0, 7) > month;
}

export function balanceHistory(input: {
  accounts: readonly HistoryAccount[];
  flows: Iterable<HistoryFlow>;
  goalsNow: number;
  goalMovements: readonly HistoryGoalMovement[];
  months: readonly string[];
  /** Optional inclusive day, in the last month, for a year-to-date snapshot. */
  through?: string;
}): BalanceHistory {
  // A posting changes every snapshot strictly before it. Find the end
  // of that prefix once, then accumulate backwards per account. No copy
  // of the ledger and no per-month rescans, including for partial months.
  const months = [...new Set(input.months)].sort();
  const indexes = new Map(months.map((month, index) => [month, index]));
  const empty = () => Array<number>(months.length).fill(0);
  const add = (buckets: number[], date: string, amount: number) => {
    let low = 0, high = months.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (afterSnapshot(date, months[mid], input.through)) low = mid + 1;
      else high = mid;
    }
    if (low) buckets[low - 1] = addBooked(buckets[low - 1], amount);
  };
  const rewind = (balance: number, buckets: number[]) => {
    let delta = 0;
    const values = empty();
    for (let i = buckets.length - 1; i >= 0; i--) {
      delta = addBooked(delta, buckets[i]);
      values[i] = addBooked(balance, -delta);
    }
    return input.months.map(month => values[indexes.get(month)!]);
  };
  const byAccount = new Map(input.accounts.map(account => [account.id, empty()]));
  for (const flow of input.flows) {
    const buckets = byAccount.get(flow.accountId);
    if (buckets) add(buckets, flow.date, flow.signed);
  }
  const goalFlows = empty();
  for (const item of input.goalMovements) add(goalFlows, item.date, item.amount);

  return {
    months: [...input.months],
    accounts: input.accounts.map((account) => ({
      ...account,
      values: rewind(account.balance, byAccount.get(account.id)!)
    })),
    goals: rewind(input.goalsNow, goalFlows)
  };
}
