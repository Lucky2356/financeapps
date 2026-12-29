import type { InvestmentData } from "@/types/finance";
import type { AssetKind } from "@/types/enums";

type OwnedSecurity = { ticker: string; name: string; assetKind?: AssetKind };

/**
 * Бумаги, которые у человека уже есть, — портфель и список наблюдения.
 *
 * Ими открывается поиск, пока не набрано ни буквы: чаще всего ищут то, что уже
 * держат, и заставлять набирать тикер целиком ради этого незачем.
 */
export function ownedSecurities(data: InvestmentData): OwnedSecurity[] {
  // Одна бумага может быть и в портфеле, и в списке наблюдения — в подсказках
  // она нужна один раз. Обычным циклом, а не отбором с побочным действием
  // внутри: `filter`, который заодно пополняет множество, читается как загадка.
  const byTicker = new Map<string, OwnedSecurity>();
  const securities: OwnedSecurity[] = data.securities;
  const owned: OwnedSecurity[] = [...data.portfolio, ...data.watchlist];
  for (const row of owned) {
    if (!byTicker.has(row.ticker)) byTicker.set(row.ticker, {
      ticker: row.ticker, name: row.name,
      assetKind: row.assetKind ?? securities.find(s => s.ticker === row.ticker)?.assetKind
    });
  }
  return [...byTicker.values()];
}
