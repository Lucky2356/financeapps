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
  if (event.type === "SELL") {
    if (Number(input.fee) < 0 || Number(input.buyPrice) < 0)
      throw new Error(apiText("api.inv.saleCosts"));
    if (!Number.isFinite(event.quantity) || event.quantity < 0.000001)
      throw new Error(apiText("api.inv.quantityPositive"));
    if (
      event.sellPrice <= 0 ||
      ![event.fee, event.buyPrice, event.quantity * event.sellPrice].every(Number.isFinite)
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
  if (position && event.quantity > 0) takeFromPortfolio(state, event, position);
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
                    item.currentPrice, item.accruedInterest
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

  const current = state.investments.portfolio.find((item) => item.ticker === event.ticker);
  if (!current) {
    // When the final sale happened elsewhere, undoing an earlier one first
    // must return just its lots, not the whole position from the last sale.
    const reference =
      sold.position ??
      state.realizedInvestmentEvents.find(
        (other) => other.ticker === event.ticker && other.soldFrom?.position
      )?.soldFrom?.position;
    if (reference) {
      const quantity = event.quantity;
      const average = sold.lots?.length
        ? summarizeLots(sold.lots).averageBuyPrice
        : sold.averageBuyPrice;
      const restored = sold.position ?? {
        ...reference,
        quantity,
        lots: sold.lots,
        averageBuyPrice: average,
        currentValue: roundMoney(reference.currentPrice * quantity),
        pnl: holdingProfit(
          { quantity, averageBuyPrice: average, lots: sold.lots },
          reference.currentPrice, reference.accruedInterest
        )
      };
      state.investments = {
        ...state.investments,
        portfolio: [...state.investments.portfolio, restored]
      };
    }
    return;
  }

  // Merge the lots back only when the position still keeps lots — half a set
  // of them would not add up to the quantity beside it.
  //
  // Позиция продавалась без покупок (количество и средняя руками), а лоты
  // появились потом — «Докупить» сделал из остатка первый лот. Проданные бумаги
  // возвращаются тогда отдельным лотом по прежней средней: без него количество
  // было бы больше суммы лотов, и следующая докупка, считающая по лотам,
  // теряла вернувшиеся бумаги.
  const returned: PurchaseLot[] = sold.lots?.length
    ? sold.lots
    : current.lots?.length && sold.averageBuyPrice > 0
      ? [{ date: event.date, quantity: event.quantity, price: sold.averageBuyPrice }]
      : [];
  const lots =
    current.lots && returned.length ? sortLots([...current.lots, ...returned]) : current.lots;
  const quantity = roundQuantity(current.quantity + event.quantity);
  const average = lots?.length ? summarizeLots(lots).averageBuyPrice : sold.averageBuyPrice;
  state.investments = {
    ...state.investments,
    portfolio: state.investments.portfolio.map((item) =>
      item.ticker === event.ticker
        ? {
            ...item,
            quantity,
            averageBuyPrice: average,
            currentValue: roundMoney(item.currentPrice * quantity),
            // Прибыль — по чистой цене, без НКД, как в buildInvestmentsPage.
            pnl: holdingProfit({ quantity, averageBuyPrice: average, lots }, item.currentPrice, item.accruedInterest),
            ...(lots?.length ? { lots } : {})
          }
        : item
    )
  };
}
