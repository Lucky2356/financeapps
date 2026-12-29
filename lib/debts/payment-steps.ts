import { effectiveDueDay, monthKey, unpaidForMonth, type AutoPayLiability } from "@/lib/debts/auto-pay";
import { isSettledDebt } from "@/lib/debts/settled";
import { roundMoney } from "@/lib/utils";

/** Payment per month from offset (zero is this month) until the next change. */
export type PaymentStep = { offset: number; amount: number };

// Use the same monthly exceptions as the cash-flow chart. Counting from
// the first due date alone would miss partial or prepaid future months.
export function estimatedPayoffDate(debt: AutoPayLiability, today: Date, interest: number) {
  if (!debt.dueDay) return null;
  const steps = paymentSteps(
    [{ ...debt, balance: roundMoney(debt.balance + interest) }],
    today,
    amount => amount
  );
  const offset = (steps.at(-1)?.offset ?? 0) - 1;
  if (offset < 0) return null;
  const month = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  if (!Number.isFinite(month.getTime()) || month.getFullYear() > 9999) return null;
  return new Date(Date.UTC(month.getFullYear(), month.getMonth(), effectiveDueDay(debt.dueDay, month)));
}

// Keep long uniform stretches compact. Count down the debt in its own minor
// units before converting each instalment, including the final partial one.
export function paymentSteps<T extends AutoPayLiability>(
  debts: readonly T[], today: Date, convert: (amount: number, debt: T) => number
): PaymentStep[] {
  const changes = new Map<number, number>([[0, 0]]);
  const current = monthKey(today);
  for (const debt of debts) {
    if (isSettledDebt(debt) || debt.balance <= 0 || debt.minPayment <= 0) continue;
    const regular = Math.round(debt.minPayment * 100);
    if (!regular) continue;
    let balance = Math.round(debt.balance * 100);
    let offset = 0;
    function charge(cents: number, months: number) {
      if (months <= 0) return;
      const cost = Math.round(roundMoney(convert(cents / 100, debt)) * 100);
      changes.set(offset, (changes.get(offset) ?? 0) + cost);
      offset += months;
      changes.set(offset, (changes.get(offset) ?? 0) - cost);
      balance -= cents * months;
    }

    const overrides = new Set([current, ...Object.keys(debt.futureDue ?? {})]);
    if (debt.lastPaidMonth) overrides.add(debt.lastPaidMonth);
    for (const key of [...overrides].sort()) {
      if (!balance) break;
      const [year, month] = key.split("-").map(Number);
      const at = (year - today.getFullYear()) * 12 + month - 1 - today.getMonth();
      if (!Number.isInteger(at) || at < offset) continue;
      charge(regular, Math.min(at - offset, Math.floor(balance / regular)));
      if (!balance || at > offset) break;
      charge(Math.min(balance, Math.round(unpaidForMonth(debt, key, current) * 100)), 1);
    }
    charge(regular, Math.floor(balance / regular));
    if (balance > 0) charge(balance, 1);
  }
  let total = 0;
  return [...changes].sort(([a], [b]) => a - b)
    .filter(([offset, delta]) => offset === 0 || delta !== 0)
    .map(([offset, delta]) => {
      total += delta;
      return { offset, amount: total / 100 };
    });
}
