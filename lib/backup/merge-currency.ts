import { convert, type CurrencyCode, type CurrencyRates } from "@/lib/currency";

export type Conversion = {
  profile: string;
  id: string;
  from: CurrencyCode;
  to: CurrencyCode;
};

export type MergeApproval = {
  conversions: Conversion[];
  rates: CurrencyRates;
  quotedAt: number;
};

export function quotedRate({ from, to }: Conversion, rates: CurrencyRates) {
  for (const code of [from, to]) {
    if (code === "RUB") continue;
    const value = rates[code];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  }
  const rate = convert(1, from, to, rates);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
