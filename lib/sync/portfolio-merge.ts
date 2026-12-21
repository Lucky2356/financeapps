import { isUsableLot, sortLots, summarizeLots, type PurchaseLot } from "@/lib/investments/lots";
import { roundMoney } from "@/lib/utils";

type Row = Record<string, unknown>;

// Only combine append-only trades. An edit or sale must not resurrect a lot.
function additions(start: Row | undefined, position: Row) {
  if (!Array.isArray(position.lots) || !position.lots.every(isUsableLot)) return null;
  const lots: PurchaseLot[] = [...position.lots];
  if (summarizeLots(lots).quantity !== position.quantity) return null;
  const old: PurchaseLot[] = (start?.lots as PurchaseLot[]) ?? [];
  if (start && !old.length) {
    const index = lots.findIndex(
      (l) => l.quantity === start.quantity && l.price === start.averageBuyPrice
    );
    if (index < 0) return null;
    lots.splice(index, 1);
  }
  for (const lot of old) {
    const index = lots.findIndex(
      (l) =>
        l.date === lot.date &&
        l.price === lot.price &&
        l.quantity === lot.quantity &&
        l.tradeId === lot.tradeId
    );
    if (index < 0) return null;
    lots.splice(index, 1);
  }
  return lots.length ? lots : null;
}

export function combinePurchases(
  start: Row | undefined,
  left: Row,
  right: Row,
  local: Row,
  remote: Row,
  ancestor: Row | null
): Row | null {
  const a = additions(start, left);
  const b = additions(start, right);
  if (!a || !b) return null;
  const known = new Map(b.filter((l) => l.tradeId).map((l) => [l.tradeId, l]));
  // Older versions only identified cash debits. Require disjoint receipts
  // before treating two anonymous sets of lots as independent purchases.
  if ([...a, ...b].some((l) => !l.tradeId)) {
    const ids = (book: Row | null) =>
      ((book?.purchaseDebits ?? []) as Row[])
        .filter((d) => d.ticker === left.ticker && !d.reversedOn)
        .map((d) => d.id);
    const before = new Set(ids(ancestor));
    const mine = ids(local).filter((id) => !before.has(id));
    const theirs = ids(remote).filter((id) => !before.has(id));
    if (!mine.length || !theirs.length || mine.some((id) => theirs.includes(id))) return null;
  }
  const lots = sortLots([
    ...(right.lots as PurchaseLot[]),
    ...a.filter((l) => !known.has(l.tradeId))
  ]);
  const { quantity, averageBuyPrice, totalCost } = summarizeLots(lots);
  const price = Number(right.currentPrice);
  return {
    ...right,
    lots,
    quantity,
    averageBuyPrice,
    ...(Number.isFinite(price)
      ? {
          currentValue: roundMoney(quantity * price),
          pnl: roundMoney(roundMoney(quantity * (price - Number(right.accruedInterest ?? 0))) - totalCost)
        }
      : {})
  };
}
