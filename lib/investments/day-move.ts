/** Board percentages use yesterday's close as denominator. Remove
 * accrued interest since a bond's quoted change applies to its clean price. */
export function dayMove(
  portfolio: readonly {ticker: string; currentValue: number; accruedInterest?: number; quantity: number}[],
  changes: ReadonlyMap<string, number>
) {
  let previous = 0;
  let today = 0;
  for (const p of portfolio) {
    const change = changes.get(p.ticker);
    if (change === undefined || !Number.isFinite(change) || change <= -100) continue;
    const clean = p.currentValue - (p.accruedInterest ?? 0) * p.quantity;
    if (!(clean > 0)) continue;
    previous += clean / (1 + change / 100);
    today += clean;
  }
  const delta = today - previous;
  return { previous, delta, percent: previous > 0 ? 100 * delta / previous : 0 };
}
