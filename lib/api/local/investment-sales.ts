import { id, toFormObject } from "@/lib/api/local/helpers";
import { holdingProfit, lotUnitCost, sortLots, summarizeLots } from "@/lib/investments/lots";
import { sellOldest, roundQuantity } from "@/lib/investments/fifo-sale";
import { convert, isSupportedCurrency, type CurrencyRates } from "@/lib/currency";
import { roundMoney } from "@/lib/utils";
import { isoDay } from "@/lib/net-worth-snapshots";
import type { InvestmentData, PurchaseLot, RealizedInvestmentEvent } from "@/types/finance";
import type { LocalState } from "@/lib/api/local/state";
import { findOrCreateAppCategory, ratesOf } from "@/lib/api/local/money";
import { dataText } from "@/lib/i18n/data-text";
import { upsertTransaction, deleteTransaction } from "@/lib/api/local/ledger";
import { apiText, moneyRangeText } from "@/lib/i18n/api-text";

// Realized investment events (desktop tax ledger): sells and dividends.
export function investmentEventsPage(state: LocalState): {
  events: RealizedInvestmentEvent[];
  currency: string;
  rates: CurrencyRates;
} {
  // The rates travel with the events: a sale booked in dollars has to be
  // brought to the app's currency before the tax scale means anything.
  return {
    events: [...(state.realizedInvestmentEvents ?? [])],
    currency: state.currency,
    rates: ratesOf(state)
  };
}

export function addRealizedEvent(state: LocalState, body: unknown): RealizedInvestmentEvent {
  const input = toFormObject(body);
  const requestedCurrency = String(input.currency ?? "").toUpperCase();
  const event: RealizedInvestmentEvent = {
    id: id("revent"),
    type: input.type === "DIVIDEND" ? "DIVIDEND" : "SELL",
    ticker:
      String(input.ticker ?? "")
        .trim()
        .toUpperCase() || "—",
    name: String(input.name ?? "").trim(),
    date: String(input.date ?? "").slice(0, 10) || isoDay(new Date()),
    quantity: Math.max(Number(input.quantity ?? 0), 0),
    sellPrice: Math.max(Number(input.sellPrice ?? 0), 0),
    buyPrice: Math.max(Number(input.buyPrice ?? 0), 0),
    amount: Math.max(Number(input.amount ?? 0), 0),
    ...(input.type === "DIVIDEND" &&
    Number.isFinite(Number(input.grossAmount)) &&
    Number(input.grossAmount) >= Number(input.amount)
      ? { grossAmount: Number(input.grossAmount) }
      : {}),
    fee: Math.max(Number(input.fee ?? 0), 0),
    currency: isSupportedCurrency(requestedCurrency) ? requestedCurrency : state.currency
  };
  if (event.type === "DIVIDEND" && (!Number.isFinite(event.amount) || event.amount <= 0))
    throw new Error(moneyRangeText());
  if (event.type === "DIVIDEND") {
    const date = new Date(event.date + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== event.date)
      throw new Error(apiText("api.validation.date"));
    if (input.payoutDate) {
      const payout = String(input.payoutDate);
      const record = new Date(payout + "T00:00:00Z");
      if (!Number.isFinite(record.getTime()) || record.toISOString().slice(0, 10) !== payout || payout > event.date)
        throw new Error(apiText("api.validation.date"));
      if (state.realizedInvestmentEvents.some((e) =>
        e.type === "DIVIDEND" && e.ticker === event.ticker && e.payoutDate === payout
      )) throw new Error(apiText("api.inv.recheck"));
      // The same calendar payout can be confirmed offline on two devices.
      // Give both confirmations one merge identity, leaving manual entries alone.
      event.id = "payout-" + encodeURIComponent(event.ticker) + "-" + payout;
      event.payoutDate = payout;
    }
  }
  if (event.type === "SELL") {
    const day = new Date(event.date + "T00:00:00Z");
    if (
      !Number.isFinite(day.getTime()) ||
      day.toISOString().slice(0, 10) !== event.date ||
      event.date > isoDay(new Date())
    )
      throw new Error(apiText("api.inv.saleDate"));
    if (Number(input.fee) < 0 || Number(input.buyPrice) < 0)
      throw new Error(apiText("api.inv.saleCosts"));
    if (
      !Number.isFinite(event.quantity) ||
      event.quantity < 0.000001 ||
      roundQuantity(event.quantity) !== event.quantity
    )
      throw new Error(apiText("api.inv.quantityPositive"));
    if (
      event.sellPrice <= 0 ||
      ![event.fee, event.quantity * event.buyPrice, event.quantity * event.sellPrice].every(Number.isFinite)
    )
      throw new Error(apiText("api.inv.salePrice"));
  }
  state.realizedInvestmentEvents = [event, ...(state.realizedInvestmentEvents ?? [])];
  if (event.type === "SELL") applySale(state, event, input.accountId);
  return event;
}

/**
 * A sale leaves the portfolio as well as the tax ledger.
 *
 * Recording one used to do neither: the shares stayed in the holdings, the
 * money never arrived anywhere, and the same gain was counted twice — once as
 * realized in the report and again in the "if you sold today" estimate, which
 * values what is still held. The position is written down here, oldest lots
 * first (a share bought in 2023 is the one being sold, and that is what the
 * tax on it is based on), and the proceeds can land on a chosen account as an
 * ordinary income row so the money is somewhere the owner can see it.
 */
export function applySale(state: LocalState, event: RealizedInvestmentEvent, accountId?: string) {
  const position = state.investments.portfolio.find((item) => item.ticker === event.ticker);
  // Бумаги нет в портфеле (её не заводили или уже убрали) — портфель не
  // трогается, но деньги за неё всё равно приходят на названный счёт. Раньше
  // продажа тут и заканчивалась: запись в налоговом журнале была, денег нигде.
  if (position && event.quantity > 0) {
    // When backdating a sale, later disposals must use the remaining lots.
    const later = subsequentSales(state, event);
    if (later.length) restoreLots(state, position, later);
    takeFromPortfolio(state, event, holding(state, event.ticker)!);
    replay(state, later);
  }
  postProceeds(state, event, accountId);
}

function takeFromPortfolio(
  state: LocalState,
  event: RealizedInvestmentEvent,
  position: InvestmentData["portfolio"][number]
) {
  if (event.quantity > position.quantity)
    throw new Error(
      apiText("api.inv.sellTooMuch", {
        quantity: position.quantity,
        ticker: position.ticker
      })
    );

  const { left, kept, taken, average } = sellOldest(position, event.quantity);
  if (taken.some((lot) => lot.date > event.date)) {
    const available = summarizeLots(
      (position.lots ?? []).filter((l) => l.date <= event.date)
    ).quantity;
    throw new Error(apiText("api.inv.sellTooMuch", { quantity: available, ticker: event.ticker }));
  }
  state.investments = {
    ...state.investments,
    portfolio:
      left > 0
        ? state.investments.portfolio.map((item) =>
            item.ticker === position.ticker
              ? {
                  ...item,
                  quantity: left,
                  averageBuyPrice: average,
                  currentValue: roundMoney(item.currentPrice * left),
                  // Прибыль — по чистой цене, без НКД, как в buildInvestmentsPage.
                  pnl: holdingProfit(
                    { quantity: left, averageBuyPrice: average, lots: kept },
                    item.currentPrice,
                    item.accruedInterest
                  ),
                  ...(kept.length ? { lots: kept } : {})
                }
              : item
          )
        : state.investments.portfolio.filter((item) => item.ticker !== position.ticker)
  };
  // Everything the sale changed, so it can be changed back — a sale typed by
  // mistake used to be undeletable in the only way that mattered: the record
  // went, the shares did not come back.
  // Цена покупки для налога — из тех самых лотов, что ушли (FIFO), если её не
  // ввели руками. Раньше её всегда вводили сами, и налог мог считаться с одной
  // цены, а портфель списывался по другой.
  const automaticCost = !(event.buyPrice > 0);
  if (automaticCost) {
    const rubles = taken.length ? lotUnitCost(taken) : position.averageBuyPrice;
    event.buyPrice = convert(rubles, "RUB", event.currency, ratesOf(state));
  }
  event.soldFrom = {
    automaticCost,
    averageBuyPrice: position.averageBuyPrice,
    ...(taken.length ? { lots: taken } : {}),
    ...(left > 0 ? {} : { position })
  };
}

function postProceeds(state: LocalState, event: RealizedInvestmentEvent, accountId?: string) {
  // Where the money went, if the owner said. Without an account the sale is
  // still recorded — some people keep the cash with the broker and track it
  // as a position of its own.
  if (!accountId) return;
  // Named an account that no longer takes money? Say so. Passing over it left
  // the shares sold and the proceeds nowhere at all.
  const account = state.accounts.find((item) => item.id === accountId && !item.isArchived);
  if (!account) throw new Error(apiText("api.account.pickActive"));
  const proceeds = roundMoney(event.quantity * event.sellPrice - event.fee);
  if (proceeds <= 0) throw new Error(apiText("api.inv.saleCosts"));
  const category = findOrCreateAppCategory(state, "data.cat.investments", "INCOME");
  const posted = upsertTransaction(
    state,
    {
      amount: String(
        roundMoney(convert(proceeds, event.currency, account.currency, ratesOf(state)))
      ),
      type: "INCOME",
      accountId: account.id,
      categoryId: category.id,
      date: event.date,
      description: dataText("data.tx.sale", undefined, { ticker: event.ticker })
    },
    "POST"
  );
  // Продажа бумаги не из портфеля помнит только операцию с деньгами:
  // `outsidePortfolio` говорит undoSale, что бумаги возвращать некуда.
  event.soldFrom = {
    ...(event.soldFrom ?? { averageBuyPrice: 0, outsidePortfolio: true }),
    transactionId: posted.id
  };
}

/**
 * Deleting a sale puts back what recording it took away.
 *
 * Until this existed the two halves disagreed: creating the record emptied
 * the position and posted the money, deleting it only dropped a line from the
 * tax ledger. A mistyped sale could be removed from the report and still be
 * missing from the portfolio for good.
 */
export function undoSale(state: LocalState, event: RealizedInvestmentEvent) {
  const sold = event.soldFrom;
  if (!sold) return;
  if (sold.transactionId) deleteTransaction(state, sold.transactionId, true);
  if (sold.outsidePortfolio) return;

  const later = subsequentSales(state, event);
  const reference =
    holding(state, event.ticker) ??
    sold.position ??
    later.find((e) => e.soldFrom?.position)?.soldFrom?.position ??
    state.realizedInvestmentEvents.find((e) => e.ticker === event.ticker && e.soldFrom?.position)
      ?.soldFrom?.position;
  if (!reference) throw new Error(apiText("api.inv.recheck"));
  restoreLots(state, reference, [event, ...later]);
  replay(state, later);
}

function holding(state: LocalState, ticker: string) {
  return state.investments.portfolio.find((p) => p.ticker === ticker);
}

function subsequentSales(state: LocalState, event: RealizedInvestmentEvent) {
  // Events are stored newest first. Keep the original order within a day.
  const history = state.realizedInvestmentEvents;
  const at = history.findIndex((e) => e.id === event.id);
  return history
    .filter(
      (e, i) =>
        e.ticker === event.ticker &&
        e.type === "SELL" &&
        e.soldFrom &&
        !e.soldFrom.outsidePortfolio &&
        (e.date > event.date || (e.date === event.date && i < at))
    )
    .reverse()
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Reconstruct the shares only, using snapshots for metadata, never as an
// additional holding. A buy after a full exit may have only a manual average.
function restoreLots(
  state: LocalState,
  reference: InvestmentData["portfolio"][number],
  events: RealizedInvestmentEvent[]
) {
  const current = holding(state, reference.ticker);
  const lots: PurchaseLot[] = events.flatMap((e) => {
    const sold = e.soldFrom!;
    return sold.lots?.length
      ? sold.lots
      : [
          {
            date: e.date,
            quantity: e.quantity,
            price: sold.averageBuyPrice
          }
        ];
  });
  if (current)
    lots.push(
      ...(current.lots?.length
        ? current.lots
        : [
            {
              date: isoDay(new Date()),
              quantity: current.quantity,
              price: current.averageBuyPrice
            }
          ])
    );
  const { quantity, averageBuyPrice } = summarizeLots(lots);
  const expected = roundQuantity(
    (current?.quantity ?? 0) + events.reduce((a, e) => a + e.quantity, 0)
  );
  if (quantity !== expected) throw new Error(apiText("api.inv.recheck"));
  const restored = {
    ...reference,
    quantity,
    averageBuyPrice,
    lots: sortLots(lots),
    currentValue: roundMoney(reference.currentPrice * quantity),
    pnl: holdingProfit(
      { quantity, averageBuyPrice, lots },
      reference.currentPrice,
      reference.accruedInterest
    )
  };
  const portfolio = state.investments.portfolio;
  state.investments = {
    ...state.investments,
    portfolio: current
      ? portfolio.map((p) => (p === current ? restored : p))
      : [...portfolio, restored]
  };
}

// A newly entered purchase can predate an already recorded sale. Reuse
// the sale undo/replay path so cash entries and manual cost bases survive.
export function replayAfterPurchase(state: LocalState, ticker: string, firstDay: string) {
  const events = state.realizedInvestmentEvents
    .filter(e => e.ticker === ticker && e.type === "SELL" && e.date >= firstDay &&
      e.soldFrom && !e.soldFrom.outsidePortfolio)
    .reverse()
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!events.length) return;
  const position = holding(state, ticker);
  if (!position) throw new Error(apiText("api.inv.recheck"));
  restoreLots(state, position, events);
  replay(state, events);
}

function replay(state: LocalState, events: RealizedInvestmentEvent[]) {
  const changes = new Map<string, RealizedInvestmentEvent>();
  for (const original of events) {
    const position = holding(state, original.ticker);
    if (!position) throw new Error(apiText("api.inv.recheck"));
    const source = original.soldFrom!;
    const oldCost = source.lots?.length ? lotUnitCost(source.lots) : source.averageBuyPrice;
    const automatic =
      source.automaticCost ?? (original.currency === "RUB" && original.buyPrice === oldCost);
    const revised = { ...original, buyPrice: automatic ? 0 : original.buyPrice };
    takeFromPortfolio(state, revised, position);
    const updated = revised.soldFrom!;
    if (source.transactionId) updated.transactionId = source.transactionId;
    // Keep the historical exchange rate when reallocating cost. Never post
    // the proceeds a second time, or replace a manually supplied cost.
    if (automatic && original.currency !== "RUB" && oldCost > 0) {
      const cost = updated.lots?.length ? lotUnitCost(updated.lots) : updated.averageBuyPrice;
      revised.buyPrice = (original.buyPrice * cost) / oldCost;
    }
    changes.set(original.id, revised);
  }
  if (changes.size)
    state.realizedInvestmentEvents = state.realizedInvestmentEvents.map(
      (e) => changes.get(e.id) ?? e
    );
}
