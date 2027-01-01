import { roundMoney as round } from "@/lib/utils";
import type { PaymentStep } from "@/lib/debts/payment-steps";

// «Что если»: как крупная покупка или кредит скажутся на деньгах — до покупки.
//
// Считается на тех же числах, что и вся остальная картина приложения: деньги
// на счетах, подушка на накопительных, средний доход и расход за три месяца,
// платежи по долгам, цели с их взносами. Ничего не записывается — это прикидка,
// и её можно крутить сколько угодно.
//
// Чистые функции: экран пересчитывает ответ на каждое нажатие клавиши.

export type WhatIfBase = {
  currency: string;
  /** Наличные и карты — то, с чего платят. */
  liquid: number;
  /** Накопительные счета — подушка. */
  savings: number;
  avgIncome: number;
  avgExpense: number;
  /** Current month and the next eleven, including actual scheduled expenses. */
  expenseSchedule?: number[];
  ongoingExpense?: number;
  /** Платежи по долгам в месяц, уже идущие. */
  debtPayments: number;
  debtSchedule?: PaymentStep[];
  /** Сколько месяцев подушки человек себе поставил целью. */
  cushionTarget: number;
  goals: Array<{
    id: string;
    title: string;
    target: number;
    saved: number;
    /** Сколько человек откладывает на цель в месяц. */
    monthly: number;
  }>;
};

export type WhatIfScenario = {
  amount: number;
  mode: "cash" | "credit";
  /** Откуда платить сразу: со счетов или из подушки. */
  from: "liquid" | "savings" | "combined";
  /** Кредит или рассрочка. */
  months: number;
  ratePercent: number;
  downPayment: number;
};

export type GoalOutlook = {
  id: string;
  title: string;
  /** Месяцев до цели; null — при таком темпе не дойти никогда. */
  before: number | null;
  after: number | null;
};

export type WhatIfResult = {
  available: number;
  remaining: number;
  monthlyPayment: number;
  overpayment: number;
  cushionBefore: number;
  cushionAfter: number;
  /** Savings left when a finite payment schedule is fully covered without income. */
  coveredBalanceBefore: number | null;
  coveredBalanceAfter: number | null;
  freeBefore: number;
  freeAfter: number;
  /** Все деньги (счета + подушка) по месяцам на год вперёд; [0] — сегодня. */
  pathBefore: number[];
  pathAfter: number[];
  goals: GoalOutlook[];
  verdict: "ok" | "tight" | "danger";
  /** Почему такой ответ — ключи словаря с подстановками. */
  reasons: Array<{ key: string; vars?: Record<string, string | number> }>;
};

/** Платёж по кредиту: аннуитет; без процентов — сумма поровну. */
export function annuity(principal: number, months: number, ratePercent: number): number {
  if (principal <= 0 || months <= 0) return 0;
  const monthly = ratePercent / 100 / 12;
  if (monthly <= 0) return round(principal / months);
  return round((principal * monthly) / -Math.expm1(-months * Math.log1p(monthly)));
}

/** Месяцев до цели при взносе `monthly`; null — не дойти. */
function monthsToGoal(target: number, saved: number, monthly: number): number | null {
  const left = target - saved;
  if (left <= 0) return 0;
  if (monthly <= 0) return null;
  // Avoid adding a month for a floating-point tail (0.28 / 0.01).
  return Math.ceil(Number((left / monthly).toPrecision(15)));
}

const HORIZON = 12;

export function simulate(base: WhatIfBase, scenario: WhatIfScenario): WhatIfResult {
  const amount = round(Math.max(0, scenario.amount));
  const credit = scenario.mode === "credit";
  const down = credit ? round(Math.min(amount, Math.max(0, scenario.downPayment))) : 0;
  const months = Math.max(1, Math.min(1200, Math.round(scenario.months)));
  const rate = Math.max(0, scenario.ratePercent);
  const principal = credit ? round(amount - down) : 0;
  const payment = annuity(principal, months, rate);
  // Последний взнос закрывает остаток, включая разницу округления.
  let balance = principal;
  let overpayment = 0;
  const cumulative = [0];
  for (let i = 1; i <= months && balance > 0; i++) {
    const interest = round((balance * rate) / 1200);
    const total = round(balance + interest);
    const paid = i === months ? total : Math.min(total, payment);
    balance = round(total - paid);
    overpayment = round(overpayment + interest);
    cumulative.push(round(cumulative[i - 1] + paid));
  }

  const freeBefore = round(base.avgIncome - base.avgExpense - base.debtPayments);
  const freeAfter = round(freeBefore - payment);

  const upfront = credit ? down : amount;
  const fromSavings = scenario.from === "savings";
  const combined = scenario.from === "combined";
  const available = round(fromSavings ? base.savings : base.liquid + (combined ? base.savings : 0));
  const remaining = round(available - upfront);
  const fromReserve = fromSavings
    ? upfront
    : combined
      ? Math.max(0, upfront - Math.max(0, base.liquid))
      : 0;
  const savingsAfter = round(base.savings - fromReserve);

  const start = base.liquid + base.savings;
  const pathBefore: number[] = [round(start)];
  const pathAfter: number[] = [round(start - upfront)];
  const schedule = base.debtSchedule ?? [{ offset: 0, amount: base.debtPayments }];
  const expenses = (offset: number) =>
    base.expenseSchedule?.[offset] ?? base.ongoingExpense ?? base.avgExpense;
  let step = 0;
  for (let month = 1; month <= HORIZON; month += 1) {
    if (schedule[step + 1]?.offset === month - 1) step++;
    const free = round(base.avgIncome - expenses(month - 1) - schedule[step].amount);
    pathBefore.push(round(pathBefore[month - 1] + free));
    const paid = cumulative[Math.min(month, cumulative.length - 1)];
    pathAfter.push(round(pathBefore[month] - upfront - paid));
  }

  // Combine changes in the old debts with the actual (rounded) payments
  // of the proposed loan. Beyond the last change we can extrapolate directly.
  const offsets = new Set(schedule.map(row => row.offset));
  if (base.expenseSchedule)
    for (let i = 1; i <= base.expenseSchedule.length; i++) offsets.add(i);
  for (let i = 1; i < cumulative.length; i++) offsets.add(i);
  step = 0;
  const spans = [...offsets].sort((a, b) => a - b).map((offset, index, list) => {
    if (schedule[step + 1]?.offset === offset) step++;
    const free = round(base.avgIncome - expenses(offset) - schedule[step].amount);
    const due = offset + 1 < cumulative.length ? round(cumulative[offset + 1] - cumulative[offset]) : 0;
    return { offset, length: (list[index + 1] ?? Infinity) - offset, free, due };
  });
  // Without income, draw down savings over the same schedule as the chart.
  // Zero-cost months count too, even when this month's loan was paid early.
  function coverage(savings: number, includeLoan: boolean) {
    let remaining = Math.max(0, Math.round(savings * 100));
    let hasPayments = false;
    for (const span of spans) {
      const costs = Math.round((base.avgIncome - span.free + (includeLoan ? span.due : 0)) * 100);
      if (costs <= 0) continue;
      hasPayments = true;
      if (remaining < costs * span.length)
        return { months: round(span.offset + remaining / costs), balance: null };
      remaining -= costs * span.length;
    }
    return { months: Infinity, balance: hasPayments ? remaining / 100 : null };
  }
  const { months: cushionBefore, balance: coveredBalanceBefore } = coverage(base.savings, false);
  const { months: cushionAfter, balance: coveredBalanceAfter } = coverage(savingsAfter, true);

  // Reallocate from the month after a goal is completed. Jump directly to
  // the next completed goal or payment change, even for long loan terms.
  function reach(includeLoan: boolean) {
    const result = base.goals.map(goal => goal.saved >= goal.target ? 0 : null) as (number | null)[];
    const active = base.goals.map((goal, i) => ({ ...goal, i }))
      .filter(goal => result[goal.i] === null && goal.monthly > 0)
      .sort((a, b) => (a.target - a.saved) / a.monthly - (b.target - b.saved) / b.monthly);
    let planned = active.reduce((sum, goal) => sum + goal.monthly, 0);
    let first = 0;
    let funded = 0;
    for (const span of spans) {
      const free = round(span.free - (includeLoan ? span.due : 0));
      if (free <= 0) continue;
      let elapsed = 0;
      while (first < active.length) {
        const goal = active[first];
        const scale = planned > free ? free / planned : 1;
        const count = monthsToGoal(goal.target, goal.saved + goal.monthly * funded, goal.monthly * scale);
        if (count === null || elapsed + count > span.length) {
          if (Number.isFinite(span.length)) funded += scale * (span.length - elapsed);
          break;
        }
        elapsed += count;
        funded += scale * count;
        result[goal.i] = span.offset + elapsed;
        planned -= goal.monthly;
        first++;
      }
    }
    return result;
  }
  const before = reach(false), after = reach(true);
  const goals = base.goals.map((goal, i) => ({
    id: goal.id,
    title: goal.title,
    before: before[i],
    after: after[i]
  }));

  const reasons: WhatIfResult["reasons"] = [];
  let verdict: WhatIfResult["verdict"] = "ok";
  if (upfront > 0 && remaining < 0) {
    verdict = "danger";
    reasons.push({
      key: fromSavings
        ? "wi.reason.noSavings"
        : combined
          ? "wi.reason.noCombined"
          : "wi.reason.noCash",
      vars: { short: -remaining }
    });
  }
  const gap = spans.reduce((max, span) => span.due > 0 ? Math.max(max, span.due - span.free) : max, 0);
  if (gap > 0 && principal > 0) {
    verdict = "danger";
    reasons.push({ key: "wi.reason.negative", vars: { gap: round(gap) } });
  } else if (freeBefore < 0) {
    // Уже существующий дефицит не мешает оплатить разовую покупку.
    reasons.push({ key: "wi.reason.existing", vars: { gap: -freeBefore } });
  }
  const shortage = pathAfter.findIndex((value, index) => index > 0 && value < 0);
  if (shortage > 0 && amount > 0 && remaining >= 0) {
    // Distinguish a purchase that causes the shortfall from an existing one.
    if (pathBefore[shortage] >= 0) verdict = "danger";
    else if (verdict === "ok") verdict = "tight";
    reasons.push({
      key: "wi.reason.shortage",
      vars: { month: shortage, gap: -pathAfter[shortage] }
    });
  }
  if (verdict !== "danger" && cushionAfter < base.cushionTarget && cushionAfter < cushionBefore) {
    verdict = "tight";
    reasons.push({
      key: "wi.reason.cushion",
      vars: { months: cushionAfter.toFixed(1), target: base.cushionTarget }
    });
  }
  const slowed = goals.filter(
    (goal) => goal.before !== null && (goal.after === null || goal.after > goal.before)
  );
  if (verdict === "ok" && slowed.length > 0) {
    verdict = "tight";
    reasons.push({ key: "wi.reason.goals", vars: { count: slowed.length } });
  }
  if (reasons.length === 0) reasons.push({ key: "wi.reason.ok" });

  return {
    available,
    remaining,
    monthlyPayment: payment,
    overpayment,
    cushionBefore,
    cushionAfter,
    coveredBalanceBefore,
    coveredBalanceAfter,
    freeBefore,
    freeAfter,
    pathBefore,
    pathAfter,
    goals,
    verdict,
    reasons
  };
}
