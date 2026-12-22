import { roundMoney } from "@/lib/utils";

export type PayoffStrategy = "avalanche" | "snowball";

export type PayoffInput = {
  balance: number;
  /** Annual interest rate in percent (0 for interest-free). */
  interestRate: number;
  /** Fixed monthly payment applied to this debt. */
  minPayment: number;
};

// Pure debt-payoff math shared by web and desktop. Standard fixed-payment
// amortization; payoff ordering for the two common consumer strategies.
export class DebtPayoffService {
  /** Fixed instalments with a partial final payment. A tiny rate and payment
   * can produce billions of periods, so never loop over the loan term. */
  estimate(balance: number, annualRatePct: number, monthlyPayment: number) {
    if (balance <= 0) return { months: 0, interest: 0 };
    const rate = Math.max(0, annualRatePct / 1200);
    const firstInterest = balance * rate;
    if (monthlyPayment <= firstInterest) return null;
    const growth = Math.log1p(rate);
    const exact = rate
      ? -Math.log1p(-firstInterest / monthlyPayment) / growth
      : balance / monthlyPayment;
    if (!Number.isFinite(exact)) return null;
    const months = Math.max(1, Math.ceil(exact - Number.EPSILON * 8 * Math.max(1, exact)));
    if (!rate || months === 1) return { months, interest: roundMoney(firstInterest) };

    // Present value of the remaining fraction of a payment, just before
    // the final month. expm1 retains precision even for a very small rate.
    const fraction = Math.min(1, Math.max(0, exact - (months - 1)));
    const remaining = monthlyPayment * (-Math.expm1(-fraction * growth) / rate);
    const interest = (months - 1) * monthlyPayment - balance + remaining * (1 + rate);
    return { months, interest: Math.max(0, roundMoney(interest)) };
  }

  monthsToPayoff(balance: number, annualRatePct: number, monthlyPayment: number): number | null {
    return this.estimate(balance, annualRatePct, monthlyPayment)?.months ?? null;
  }

  totalInterest(balance: number, annualRatePct: number, monthlyPayment: number): number | null {
    return this.estimate(balance, annualRatePct, monthlyPayment)?.interest ?? null;
  }

  // Payoff order: "avalanche" tackles the highest interest rate first (cheapest
  // overall); "snowball" tackles the smallest balance first (fastest wins).
  order<T extends PayoffInput>(debts: T[], strategy: PayoffStrategy): T[] {
    const copy = [...debts];
    copy.sort((left, right) =>
      strategy === "avalanche"
        ? right.interestRate - left.interestRate
        : left.balance - right.balance
    );
    return copy;
  }
}
