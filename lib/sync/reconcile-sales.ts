import { convert, DEFAULT_CURRENCY_RATES, type CurrencyRates } from "@/lib/currency";
import { apiText } from "@/lib/i18n/api-text";
import { roundQuantity, sellOldest } from "@/lib/investments/fifo-sale";
import { holdingProfit, lotUnitCost, sortLots, summarizeLots } from "@/lib/investments/lots";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { roundMoney } from "@/lib/utils";
import type { PortfolioRow, PurchaseLot, RealizedInvestmentEvent } from "@/types/finance";

type Book = {
  investments?: { portfolio?: PortfolioRow[] };
  realizedInvestmentEvents?: RealizedInvestmentEvent[];
  currencyRates?: CurrencyRates;
};

const position = (book: Book, ticker: string) =>
  book.investments?.portfolio?.find((p) => p.ticker === ticker);

function sales(book: Book) {
  return (book.realizedInvestmentEvents ?? []).filter(
    (e) => e.type === "SELL" && e.soldFrom && !e.soldFrom.outsidePortfolio
  );
}

export function stopMerge(ticker: string): never {
  throw new MergeBlockedError(apiText("api.inv.mergeBlocked", { ticker }));
}

// With no common baseline, distinct sales from both histories cannot
// consume the same lot. A full exit leaves no position to check, so inspect
// sold lots even when both portfolios are empty. A repeated event is safe.
export function checkUnbasedSales(left: Book, right: Book) {
  const relevant = (book: Book) => (book.realizedInvestmentEvents ?? []).filter(
    event => event.type === "SELL" && !event.soldFrom?.outsidePortfolio
  );
  const a = relevant(left), b = relevant(right);
  const aIds = new Set(a.map(e => e.id)), bIds = new Set(b.map(e => e.id));
  const local = a.filter(e => !bIds.has(e.id)), remote = b.filter(e => !aIds.has(e.id));
  const tickers = new Set(remote.map(e => e.ticker));
  const shared = new Set(local.filter(e => tickers.has(e.ticker)).map(e => e.ticker));
  if (!shared.size) return;
  const sold = new Set<string>();
  for (const events of [local, remote]) {
    for (const event of events) {
      if (!shared.has(event.ticker)) continue;
      const lots = event.soldFrom?.lots;
      if (!lots?.length) stopMerge(event.ticker);
      for (const lot of lots) {
        if (!lot.tradeId || (events === remote && sold.has(lot.tradeId))) stopMerge(event.ticker);
        if (events === local) sold.add(lot.tradeId);
      }
    }
  }
}

export function priced(row: PortfolioRow, lots: PurchaseLot[]): PortfolioRow {
  const { quantity, averageBuyPrice } = summarizeLots(lots);
  return {
    ...row,
    lots,
    quantity,
    averageBuyPrice,
    currentValue: roundMoney(row.currentPrice * quantity),
    pnl: holdingProfit({ quantity, averageBuyPrice, lots }, row.currentPrice, row.accruedInterest)
  };
}

// A purchase may already be partly or entirely sold. Reassemble its parts
// before taking the union by trade ID. Never count the opening holding twice.
function newLots(
  start: PortfolioRow,
  current: PortfolioRow | undefined,
  sold: RealizedInvestmentEvent[]
) {
  const old = new Set(start.lots?.map((l) => l.tradeId));
  const trades = new Map<string, PurchaseLot>();
  for (const lot of [...(current?.lots ?? []), ...sold.flatMap((s) => s.soldFrom?.lots ?? [])]) {
    if (!lot.tradeId || old.has(lot.tradeId)) continue;
    const prev = trades.get(lot.tradeId);
    if (prev && (prev.price !== lot.price || prev.date !== lot.date)) stopMerge(start.ticker);
    trades.set(lot.tradeId, {
      ...lot,
      quantity: roundQuantity((prev?.quantity ?? 0) + lot.quantity)
    });
  }
  const quantity = start.quantity + summarizeLots([...trades.values()]).quantity;
  if (
    roundQuantity(quantity - sold.reduce((n, e) => n + e.quantity, 0)) !== (current?.quantity ?? 0)
  )
    stopMerge(start.ticker);
  return trades;
}

// Position snapshots alone cannot distinguish two identical partial sales from
// one sale delivered twice. Replay the distinct events against the common lots.
export function reconcileSales(base: Book, mine: Book, theirs: Book, merged: Book) {
  const resolved = new Set<string>();
  if (!merged.investments?.portfolio) return resolved;
  const prior = new Set(sales(base).map((e) => e.id));
  const fresh = (book: Book) => sales(book).filter((e) => !prior.has(e.id));
  const local = fresh(mine),
    remote = fresh(theirs),
    events = fresh(merged);
  const updated = new Map<string, RealizedInvestmentEvent>();
  // The ledger stores newest first. Keep its same-day order consistent
  // with the FIFO replay so undo on either device restores the same lots.
  const replayed = new Map<string, RealizedInvestmentEvent[]>();
  for (const ticker of new Set(events.map((e) => e.ticker))) {
    const ancestor = position(base, ticker);
    const a = position(mine, ticker),
      b = position(theirs, ticker);
    const left = local.filter((e) => e.ticker === ticker),
      right = remote.filter((e) => e.ticker === ticker);
    if ((!left.length && (a?.quantity ?? 0) === (ancestor?.quantity ?? 0)) ||
        (!right.length && (b?.quantity ?? 0) === (ancestor?.quantity ?? 0))) continue;
    // Both sides traded a new ticker. Its opening quantity was zero,
    // including the case where a complete exit removed the final row.
    const reference = ancestor ?? position(merged, ticker) ?? a ?? b ??
      [...left, ...right].find(e => e.soldFrom?.position)?.soldFrom?.position;
    if (!reference) stopMerge(ticker);
    const start = ancestor ?? priced(reference, []);
    const purchases = newLots(start, a, left);
    for (const [id, lot] of newLots(start, b, right)) {
      const existing = purchases.get(id);
      if (
        existing &&
        (existing.quantity !== lot.quantity ||
          existing.date !== lot.date ||
          existing.price !== lot.price)
      )
        stopMerge(ticker);
      purchases.set(id, lot);
    }
    const trades = [...purchases.values()].sort((x, y) => x.tradeId!.localeCompare(y.tradeId!));
    const order = events
      .filter((e) => e.ticker === ticker)
      .sort((x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
    replayed.set(ticker, [...order]);
    const opening = !ancestor ? [] : start.lots?.length
      ? start.lots
      : [
          {
            date: order[0].date,
            price: start.averageBuyPrice,
            quantity: start.quantity
          }
        ];
    // FIFO starts from ancestral lots, but market data comes from the
    // edited position. A sale alone must not undo the other side's quote.
    const changed = (row?: PortfolioRow) => row && (row.currentPrice !== start.currentPrice ||
      row.accruedInterest !== start.accruedInterest);
    const quote = changed(a) && changed(b) ? position(merged, ticker) ?? a
      : changed(a) ? a : changed(b) ? b : undefined;
    const openingPosition = quote
      ? { ...start, currentPrice: quote.currentPrice, accruedInterest: quote.accruedInterest }
      : start;
    let holding: PortfolioRow | undefined = trades.length
      ? priced(openingPosition, sortLots([...opening, ...trades]))
      : openingPosition;
    for (const event of order) {
      if (!holding || event.quantity > holding.quantity) stopMerge(ticker);
      const { left: remaining, taken, kept, average } = sellOldest(holding, event.quantity);
      if (taken.some(lot => lot.date > event.date)) stopMerge(ticker);
      const source = event.soldFrom!;
      const automatic =
        source.automaticCost ??
        (event.currency === "RUB" &&
          event.buyPrice ===
            (source.lots?.length
              ? summarizeLots(source.lots).averageBuyPrice
              : source.averageBuyPrice));
      const cost = taken.length ? lotUnitCost(taken) : holding.averageBuyPrice;
      const previousCost = source.lots?.length ? lotUnitCost(source.lots) : source.averageBuyPrice;
      const buyPrice =
        automatic && (event.currency === "RUB" || cost !== previousCost)
          ? event.currency === "RUB"
            ? cost
            : previousCost > 0
              ? (event.buyPrice * cost) / previousCost
              : convert(cost, "RUB", event.currency, {
                  ...DEFAULT_CURRENCY_RATES,
                  ...merged.currencyRates
                })
          : event.buyPrice;
      updated.set(event.id, {
        ...event,
        buyPrice,
        soldFrom: {
          automaticCost: automatic,
          averageBuyPrice: holding.averageBuyPrice,
          ...(source.transactionId ? { transactionId: source.transactionId } : {}),
          ...(taken.length ? { lots: taken } : {}),
          ...(remaining ? {} : { position: holding })
        }
      });
      holding = !remaining
        ? undefined
        : kept.length
          ? priced(holding, kept)
          : {
              ...holding,
              quantity: remaining,
              averageBuyPrice: average,
              currentValue: roundMoney(holding.currentPrice * remaining),
              pnl: roundMoney(
                (holding.currentPrice - (holding.accruedInterest ?? 0) - average) * remaining
              )
            };
    }
    const rows: PortfolioRow[] = merged.investments.portfolio;
    const at = rows.findIndex((p) => p.ticker === ticker);
    if (holding) {
      if (at < 0) rows.push(holding);
      else rows[at] = holding;
    } else if (at >= 0) rows.splice(at, 1);
    resolved.add(ticker);
  }
  if (updated.size)
    merged.realizedInvestmentEvents = merged.realizedInvestmentEvents?.map((e) => {
      if (!updated.has(e.id)) return e;
      const next = replayed.get(e.ticker)!.pop()!;
      return updated.get(next.id)!;
    });
  return resolved;
}
