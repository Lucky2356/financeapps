import type { Payout } from "@/lib/market/payouts";
import type { AssetKind, SecurityRisk } from "@/types/enums";

export type MarketSecurity = {
  ticker: string;
  /** Имя на языке экрана — для показа. */
  name: string;
  /**
   * Имя на языке биржи — для книги. Книга общая для устройств, и пиши в неё
   * имя на языке экрана, русское и английское устройства переписывали бы его
   * друг у друга при каждом обновлении цен, без конца гоняя книгу туда-сюда.
   * Нет — книга берёт `name`.
   */
  storedName?: string;
  /** Share, bond, fund or metal — see AssetKind. */
  assetKind: AssetKind;
  sector: string;
  risk: SecurityRisk;
  comment: string;
  price: number;
  changeDay: number;
  change30d: number;
  /**
   * How many shares trade as one lot on the exchange. Advice to buy 7 SBER is
   * advice nobody can follow — the lot is 10. Absent means one.
   */
  lotSize?: number;
  /**
   * Накопленный купонный доход (НКД) облигации на одну бумагу, в рублях. Уже
   * входит в `price` — столько стоит бумага с НКД. Прибыль считается без него:
   * средняя цена покупки у брокера — чистая, НКД при покупке платится отдельно.
   */
  accruedInterest?: number;
};

export type HistoricalPrice = {
  ticker: string;
  date: Date;
  price: number;
};

export interface MarketDataService {
  getSecurities(): Promise<MarketSecurity[]>;
  getSecurityByTicker(ticker: string): Promise<MarketSecurity | null>;
  getHistoricalPrices(ticker: string, from: Date, to: Date): Promise<HistoricalPrice[]>;
  /** История индекса Мосбиржи (IMOEX, MCFTR) — для сравнения с портфелем. */
  getIndexHistory(index: string, from: Date, to: Date): Promise<HistoricalPrice[]>;
  /** Дивиденды (акции, фонды) или купоны (облигации) по бумаге. */
  getPayouts(ticker: string, kind: AssetKind): Promise<Payout[]>;
  updateMarketPrices(): Promise<void>;
  // Search the full exchange universe by ticker or name (for adding anything
  // listed). `kind` narrows the search to one type of asset.
  searchSecurities(query: string, limit?: number, kind?: AssetKind, reportFailure?: boolean): Promise<MarketSecurity[]>;
}
