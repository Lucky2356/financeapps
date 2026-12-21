import { sortLots, summarizeLots } from "@/lib/investments/lots";
import { checkUnbasedSales, priced, stopMerge } from "@/lib/sync/reconcile-sales";
import type { LocalState } from "./state";
import type { PortfolioRow, PurchaseLot } from "@/types/finance";

// Backups have no common ancestor. Treat a trade as a purchase once, even
// when some or all of it has already been sold on the receiving device.
function soldIds(state: LocalState) {
  return new Set(
    state.realizedInvestmentEvents.flatMap((e) =>
      (e.soldFrom?.lots ?? []).map((l) => l.tradeId).filter(Boolean)
    )
  );
}

function verifiedLots(row: PortfolioRow): PurchaseLot[] {
  const lots = row.lots ?? [];
  if (summarizeLots(lots).quantity !== row.quantity) stopMerge(row.ticker);
  return lots;
}

export function mergeBackupPositions(
  state: LocalState,
  incoming: LocalState,
  tally: { added: number }
) {
  checkUnbasedSales(state, incoming);
  const result = [...state.investments.portfolio];
  // A legacy sale cannot be matched to a particular purchase. Without a
  // common ancestor, keeping both proceeds and the old shares creates money.
  // Check both directions before importing either side of the sale.
  for (const [source, target] of [
    [state, incoming],
    [incoming, state]
  ]) {
    const known = new Set(target.realizedInvestmentEvents.map((e) => e.id));
    for (const event of source.realizedInvestmentEvents) {
      if (event.type !== "SELL" || known.has(event.id) || event.soldFrom?.outsidePortfolio)
        continue;
      const held = target.investments.portfolio.find((p) => p.ticker === event.ticker);
      if (!held) continue;
      const lots = event.soldFrom?.lots;
      if (
        !lots?.length ||
        lots.some((l) => !l.tradeId) ||
        !held.lots?.length ||
        held.lots.some((l) => !l.tradeId)
      )
        stopMerge(event.ticker);
    }
  }
  const sold = soldIds(state);
  // A full sale can remove the incoming position entirely. A shared lot
  // with new disposal records must not remain held alongside its proceeds.
  const seenEvents = new Set(state.realizedInvestmentEvents.map((e) => e.id));
  const heldIds = new Set(result.flatMap((p) => p.lots?.map((l) => l.tradeId) ?? []));
  for (const event of incoming.realizedInvestmentEvents) {
    if (event.type !== "SELL" || seenEvents.has(event.id)) continue;
    if (
      event.soldFrom?.lots?.some(
        (l) => l.tradeId && (heldIds.has(l.tradeId) || sold.has(l.tradeId))
      )
    )
      stopMerge(event.ticker);
  }
  const receipts = new Set(state.investments.purchaseDebits?.map((d) => d.id));
  for (const candidate of incoming.investments.portfolio) {
    const index = result.findIndex(
      (p) => p.ticker.toUpperCase() === candidate.ticker.toUpperCase()
    );
    const held = result[index];
    const buys = candidate.lots ?? [];
    const hasNewDebit = incoming.investments.purchaseDebits?.some(
      (d) => d.ticker === candidate.ticker && !d.reversedOn && !receipts.has(d.id)
    );
    if (!held && !buys.some((l) => l.tradeId && sold.has(l.tradeId))) {
      result.push(candidate);
      tally.added++;
      continue;
    }
    const known = new Map(held?.lots?.filter((l) => l.tradeId).map((l) => [l.tradeId, l]));
    const more: PurchaseLot[] = [];
    for (const lot of buys) {
      if (!lot.tradeId || sold.has(lot.tradeId)) continue;
      const previous = known.get(lot.tradeId);
      if (previous) {
        if (
          previous.price !== lot.price ||
          previous.date !== lot.date ||
          previous.quantity !== lot.quantity
        )
          stopMerge(candidate.ticker);
        continue;
      }
      more.push(lot);
      known.set(lot.tradeId, lot);
    }
    // Older, unlabelled positions are snapshots. A second cash charge
    // without an identifiable purchase cannot safely be applied.
    if (!more.length) {
      if (hasNewDebit) stopMerge(candidate.ticker);
      continue;
    }
    verifiedLots(candidate);
    const prior = !held
      ? []
      : held.lots?.length
        ? verifiedLots(held)
        : [{ date: more[0].date, price: held.averageBuyPrice, quantity: held.quantity }];
    const combined = priced(held ?? candidate, sortLots([...prior, ...more]));
    if (held) result[index] = combined;
    else result.push(combined);
    tally.added += more.length;
  }
  return result;
}
