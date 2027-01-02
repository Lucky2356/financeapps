import { convert, type CurrencyRates } from "@/lib/currency";
import { roundMoney } from "@/lib/utils";

// Always quote RUB per foreign unit, even on the way back. For other
// crosses the quote is destination units per unit sent.
export function quote(from: string, to: string, rates?: CurrencyRates) {
  const [unit, counter] = from === "RUB" ? [to, from] : [from, to];
  return { unit, counter, rate: Number(convert(1, unit, counter, rates).toPrecision(12)) };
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
  const needed = to === "RUB" ? credit / rate : credit * reverse;
  return Math.ceil(needed * 100 - 1e-6) / 100 === debit;
}
