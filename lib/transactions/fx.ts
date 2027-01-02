import { convert, type CurrencyRates } from "@/lib/currency";
import { roundMoney } from "@/lib/utils";

// Always quote RUB per foreign unit, even on the way back. For other
// crosses the quote is destination units per unit sent.
export function quote(from: string, to: string, rates?: CurrencyRates) {
  const [unit, counter] = from === "RUB" ? [to, from] : [from, to];
  return { unit, counter, rate: convert(1, unit, counter, rates) };
}

export function parseRate(raw: unknown) {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : NaN;
  if (typeof raw !== "string") return NaN;
  const value = raw.trim().replace(",", ".");
  return /^(?:\d+\.?\d*|\.\d+)$/.test(value) ? Number(value) : NaN;
}

export function exchange(amount: number, from: string, to: string, rate: number) {
  if (from === to || !Number.isFinite(rate) || rate <= 0) return NaN;
  return roundMoney(from === "RUB" ? amount / rate : amount * rate);
}

// Historical transfers may lack a quote. Never substitute today's exchange rate.
// Either leg can be edited last, and target-based payments round the debit up.
export function consistentTransfer(
  debit: number, credit: number, from: string, to: string, rate: unknown, otherRate: unknown
) {
  if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit <= 0 || credit <= 0 ||
      rate !== otherRate) return false;
  if (rate !== undefined && (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0)) return false;
  if (from === to) return debit === credit;
  if (rate === undefined) return true;
  const reverse = from === "RUB" || to === "RUB" ? rate : 1 / rate;
  if (exchange(debit, from, to, rate) === credit || exchange(credit, to, from, reverse) === debit)
    return true;
  const sendForTarget = (fx: number) => {
    const needed = from === "RUB" ? credit * fx : credit / fx;
    return Math.ceil(needed * 100 - 1e-6) / 100;
  };
  if (sendForTarget(rate) === debit) return true;

  // Older exports rounded automatic quotes to 12 significant digits AFTER
  // converting via RUB. Bound the exact quote by half its last stored digit.
  // Non-truncated quotes only need room for floating-point evaluation order.
  const legacy = Number(rate.toPrecision(12)) === rate;
  const radius = (legacy ? 0.5 * 10 ** (Math.floor(Math.log10(rate)) - 11) : 0)
    + rate * Number.EPSILON * 4;
  const low = rate - radius, high = rate + radius;
  if (low <= 0 || !Number.isFinite(high)) return false;
  const between = (value: number, x: number, y: number) =>
    value >= Math.min(x, y) && value <= Math.max(x, y);
  return between(credit, exchange(debit, from, to, low), exchange(debit, from, to, high)) ||
    between(debit, sendForTarget(low), sendForTarget(high));
}
