import { sortLots, summarizeLots, type PurchaseLot } from "./lots";
import type { PortfolioRow } from "@/types/finance";

export function roundQuantity(value: number): number {
  return Number(value.toFixed(6));
}

export function sellOldest(position: PortfolioRow, quantity: number) {
  const left = roundQuantity(position.quantity - quantity);
  // The lots the sold shares came out of, oldest first. Both halves are kept:
  // what stays in the position, and what left it — the latter so deleting the
  // record can put the shares back where they were.
  let remaining = quantity;
  const kept: PurchaseLot[] = [];
  const taken: PurchaseLot[] = [];
  for (const lot of sortLots(position.lots ?? [])) {
    const off = Math.min(lot.quantity, Math.max(remaining, 0));
    remaining = roundQuantity(remaining - off);
    if (off > 0) taken.push({ ...lot, quantity: off });
    const rest = roundQuantity(lot.quantity - off);
    if (rest > 0) kept.push({ ...lot, quantity: rest });
  }
  // What is left cost what the lots behind it cost. Selling the oldest — the
  // cheapest, as a rule — raises the average of everything still held, and
  // carrying the old average forward reported a profit on shares that never
  // earned it.
  const average = kept.length ? summarizeLots(kept).averageBuyPrice : position.averageBuyPrice;

  return { left, taken, kept, average };
}
