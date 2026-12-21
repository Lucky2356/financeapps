// Кэшбэк: какой картой платить, сколько пришло и сколько упущено.
//
// Банки каждый месяц дают выбрать категории повышенного кэшбэка, и через
// неделю уже никто не помнит, у какой карты что. Здесь человек записывает
// условия месяца — карта, категория, процент, лимит в рублях, — а приложение
// подсказывает при записи траты, какой картой выгоднее, и считает итог:
// сколько кэшбэка пришло и сколько потеряно, когда платили не той картой.
//
// Категория «*» — «на всё остальное» (базовый процент карты).

import { roundMoney as round } from "@/lib/utils";

export const ANY_CATEGORY = "*";

export type CashbackRule = {
  id: string;
  accountId: string;
  /** YYYY-MM */
  month: string;
  categoryId: string;
  percent: number;
  /** Сколько кэшбэка максимум в месяц по этому правилу, ₽. Нет — без предела. */
  limit?: number;
};

export type CashbackSpend = {
  id: string;
  date: string;
  amount: number;
  accountId: string;
  categoryId: string;
  category: string;
};

/** Процент карты для категории в месяце: своё правило, иначе базовый «*». */
export function rateFor(
  rules: readonly CashbackRule[],
  accountId: string,
  categoryId: string,
  month: string
): CashbackRule | null {
  const mine = rules.filter((rule) => rule.month === month && rule.accountId === accountId);
  return (
    mine.find((rule) => rule.categoryId === categoryId) ??
    mine.find((rule) => rule.categoryId === ANY_CATEGORY) ??
    null
  );
}

/** Лучшая карта для категории в месяце. null — условий никто не записал. */
export function bestCard(
  rules: readonly CashbackRule[],
  categoryId: string,
  month: string
): { accountId: string; percent: number } | null {
  const accounts = [
    ...new Set(rules.filter((rule) => rule.month === month).map((r) => r.accountId))
  ];
  let best: { accountId: string; percent: number } | null = null;
  for (const accountId of accounts) {
    const rule = rateFor(rules, accountId, categoryId, month);
    if (rule && rule.percent > (best?.percent ?? 0)) best = { accountId, percent: rule.percent };
  }
  return best;
}

export function reward(rule: CashbackRule | null, spend: number): number {
  if (!rule || !Number.isFinite(spend) || spend <= 0) return 0;
  return round(Math.max(0, Math.min((spend * rule.percent) / 100, rule.limit ?? Infinity)));
}

export function bestReward(
  rules: readonly CashbackRule[],
  categoryId: string,
  month: string,
  spend: number,
  exclude: string
): { rule: CashbackRule; amount: number } | null {
  let best: { rule: CashbackRule; amount: number } | null = null;
  for (const accountId of new Set(rules.map((rule) => rule.accountId))) {
    if (accountId === exclude) continue;
    const rule = rateFor(rules, accountId, categoryId, month);
    const amount = reward(rule, spend);
    if (rule && amount > (best?.amount ?? 0)) best = { rule, amount };
  }
  return best;
}

export type CashbackSummary = {
  earned: number;
  missed: number;
  /** Remaining rule limits after real purchases, before comparing alternatives. */
  remainingLimits?: Record<string, number>;
  byAccount: Array<{ accountId: string; earned: number }>;
  /** Где упущено больше всего — «платили бы картой X». */
  missedTop: Array<{ categoryId: string; category: string; amount: number; bestAccountId: string }>;
};

/**
 * Итог месяца. Лимит правила съедается по порядку трат — как у банка: сверх
 * лимита кэшбэк не начисляется. Упущенное — разница с лучшей картой по той же
 * категории, тоже с учётом лимита лучшей карты.
 */
export function monthCashback(
  rules: readonly CashbackRule[],
  spends: readonly CashbackSpend[],
  month: string
): CashbackSummary {
  const available = rules.filter((rule) => rule.month === month).map((rule) => ({ ...rule }));
  const earnedBy = new Map<string, number>();
  const missedBy = new Map<
    string,
    { categoryId: string; category: string; amount: number; bestAccountId: string }
  >();
  const inMonth = spends
    .filter((spend) => spend.date.slice(0, 7) === month)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  // Reserve actual earnings first, including purchases made later in the month.
  // Spending an alternative card's limit cannot erase a real reward.
  const paid = inMonth.map((spend) => {
    const rule = rateFor(available, spend.accountId, spend.categoryId, month);
    const got = reward(rule, spend.amount);
    if (rule?.limit !== undefined) rule.limit = round(rule.limit - got);
    earnedBy.set(spend.accountId, (earnedBy.get(spend.accountId) ?? 0) + got);
    return { spend, got };
  });
  const remainingLimits = Object.fromEntries(
    available.flatMap((rule) => (rule.limit === undefined ? [] : [[rule.id, rule.limit] as const]))
  );
  // Compare actual payouts, not nominal percentages. Reserve each alternative
  // once so two purchases cannot both use the same unspent monthly limit.
  for (const { spend, got } of paid) {
    const best = bestReward(available, spend.categoryId, month, spend.amount, spend.accountId);
    if (!best || best.amount <= got) continue;
    const { rule } = best;
    if (rule.limit !== undefined) rule.limit = round(rule.limit - best.amount);
    const key = JSON.stringify([spend.categoryId, rule.accountId]);
    const entry = missedBy.get(key) ?? {
      categoryId: spend.categoryId,
      category: spend.category,
      amount: 0,
      bestAccountId: rule.accountId
    };
    entry.amount += best.amount - got;
    missedBy.set(key, entry);
  }
  return {
    remainingLimits,
    earned: round([...earnedBy.values()].reduce((sum, value) => sum + value, 0)),
    missed: round([...missedBy.values()].reduce((sum, value) => sum + value.amount, 0)),
    byAccount: [...earnedBy.entries()]
      .map(([accountId, value]) => ({ accountId, earned: round(value) }))
      .filter((row) => row.earned > 0)
      .sort((a, b) => b.earned - a.earned),
    missedTop: [...missedBy.values()]
      .map((entry) => ({ ...entry, amount: round(entry.amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5)
  };
}

/** Правила прошлого месяца — в этот, с новыми id. Уже заведённое не трогается. */
export function copyRules(
  rules: readonly CashbackRule[],
  from: string,
  to: string,
  makeId: () => string
): CashbackRule[] {
  const taken = new Set(
    rules.filter((rule) => rule.month === to).map((rule) => `${rule.accountId}|${rule.categoryId}`)
  );
  return rules
    .filter((rule) => rule.month === from && !taken.has(`${rule.accountId}|${rule.categoryId}`))
    .map((rule) => ({ ...rule, id: makeId(), month: to }));
}
