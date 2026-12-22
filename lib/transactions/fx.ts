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
