// Shared, pure transaction-filter logic. Used by both the desktop LocalApiClient
// (server-side paging) and the transactions UI (client-side re-filter of the
// current page) so the two never drift. Extended beyond the original
// date/type/category/account/text filters with an amount range and multiple
// categories.

import { countableAmount } from "@/lib/transactions/base-amount";
import { matchesSearch, parseSearch } from "@/lib/transactions/search";
import { isTransfer } from "@/lib/transactions/transfers";

export type TxFilterCriteria = {
  from?: string;
  to?: string;
  /**
   * "TRANSFER" is not a type a row carries: both halves of a transfer are
   * ordinary income/expense rows. It selects the pair (see `transfers.ts`).
   */
  type?: "ALL" | "INCOME" | "EXPENSE" | "TRANSFER";
  /** One or more category ids (OR-combined). Empty = any category. */
  categoryIds?: string[];
  accountId?: string;
  q?: string;
  minAmount?: number;
  maxAmount?: number;
  /** Match transactions carrying this tag (case-insensitive). */
  tag?: string;
};

// Minimal structural shape every transaction row satisfies (TransactionRow and
// the demo rows both match), so this stays decoupled from the full type.
export type FilterableTransaction = {
  date: string;
  type: string;
  amount: number;
  /** Сумма в основной валюте — у строк из API со счёта в другой валюте. */
  original?: { amount: number };
  baseAmount?: number;
  description?: string | null;
  /** Present on transfer halves recorded since 1.10.0. */
  transferId?: string;
  account: { id: string; label: string };
  category: { id: string; label: string };
  tags?: string[];
};

/** Parses a `categoryId` query value that may hold a comma-separated list. */
export function parseCategoryIds(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

/** Reads filter criteria from URL search params (single source of truth). */
export function criteriaFromParams(params: URLSearchParams): TxFilterCriteria {
  const min = params.get("minAmount");
  const max = params.get("maxAmount");
  const type = params.get("type");
  return {
    from: params.get("from") || undefined,
    to: params.get("to") || undefined,
    type: type === "INCOME" || type === "EXPENSE" || type === "TRANSFER" ? type : "ALL",
    categoryIds: parseCategoryIds(params.get("categoryId")),
    accountId: params.get("accountId") || undefined,
    q: params.get("q") || undefined,
    minAmount: min ? Number(min) : undefined,
    maxAmount: max ? Number(max) : undefined,
    tag: params.get("tag") || undefined
  };
}

/**
 * True when a transaction passes every active criterion.
 *
 * Суммы «от/до» сравниваются в основной валюте — как сортировка, итоги и
 * подписи фильтров: 100 $ — это 9 000 ₽, и «от 5 000» обязано их найти.
 * Строки из API несут `baseAmount`; книга на устройстве его не хранит, и
 * сервер передаёт пересчёт сам (`amountOf`).
 */
export function matchesCriteria<T extends FilterableTransaction>(
  transaction: T,
  criteria: TxFilterCriteria,
  amountOf: (transaction: T) => number = countableAmount,
  search?: ReturnType<typeof parseSearch>
): boolean {
  const date = transaction.date.slice(0, 10);
  if (criteria.from && date < criteria.from) return false;
  if (criteria.to && date > criteria.to) return false;
  if (criteria.type === "TRANSFER") {
    if (
      !isTransfer({
        description: transaction.description ?? null,
        transferId: transaction.transferId
      })
    ) {
      return false;
    }
  } else if (criteria.type && criteria.type !== "ALL" && transaction.type !== criteria.type) {
    return false;
  }
  if (criteria.categoryIds && criteria.categoryIds.length > 0) {
    if (!criteria.categoryIds.includes(transaction.category.id)) return false;
  }
  if (criteria.accountId && transaction.account.id !== criteria.accountId) return false;
  if (!criteria.q && criteria.minAmount === undefined && criteria.maxAmount === undefined && !criteria.tag)
    return true;
  const base = amountOf(transaction);
  if (typeof criteria.minAmount === "number" && !Number.isNaN(criteria.minAmount)) {
    if (base < criteria.minAmount) return false;
  }
  if (typeof criteria.maxAmount === "number" && !Number.isNaN(criteria.maxAmount)) {
    if (base > criteria.maxAmount) return false;
  }
  if (criteria.tag) {
    const wanted = criteria.tag.toLowerCase();
    const tags = (transaction.tags ?? []).map((tag) => tag.toLowerCase());
    if (!tags.includes(wanted)) return false;
  }
  if (criteria.q) {
    const haystack =
      `${transaction.description ?? ""} ${transaction.account.label} ${transaction.category.label} ${(transaction.tags ?? []).join(" ")}`.toLowerCase();
    // Слова и суммы: «кофе >300», «1000-3000», «5к» — см. search.ts. Сумму
    // ищут и в основной валюте, и как записана: «9000» и «100» обе находят 100 $.
    // Диапазон и порог всегда в основной валюте, как в фильтрах.
    // Ровную сумму можно найти и в валюте счёта, и в исходной валюте чека.
    const alternatives = transaction.original
      ? [transaction.amount, transaction.original.amount]
      : base === transaction.amount ? [] : [transaction.amount];
    return matchesSearch(search ?? criteria.q, haystack, base, alternatives);
  }
  return true;
}

/** Convenience: filter a list in place-safe manner. */
export function filterTransactions<T extends FilterableTransaction>(
  transactions: T[],
  criteria: TxFilterCriteria
): T[] {
  const search = criteria.q ? parseSearch(criteria.q) : undefined;
  return transactions.filter((row) => matchesCriteria(row, criteria, countableAmount, search));
}
