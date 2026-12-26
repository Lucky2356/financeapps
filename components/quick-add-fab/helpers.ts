import { isTransfer, isTransferCategoryLabel } from "@/lib/transactions/transfers";
import { isDataLabel } from "@/lib/i18n/data-text";
import type { ImportPageData, TransactionsPageData } from "@/lib/data";

export type AccountOption = ImportPageData["accounts"][number];
export type CategoryOption = ImportPageData["categories"][number];

export type QuickAddType = "INCOME" | "EXPENSE" | "TRANSFER";

/** Одна дополнительная часть разделённой покупки. */
export type SplitPart = { categoryId: string; amount: string };

/**
 * Последняя операция этого типа — верхняя строка журнала, отсортированного по
 * дате. Переводы в счёт не идут: у них нет категории.
 */
export function lastOfType(ledger: TransactionsPageData | null, type: QuickAddType) {
  if (type === "TRANSFER") return undefined;
  return ledger?.transactions.find(
    (transaction) =>
      transaction.type === type &&
      !isTransfer(transaction) &&
      transaction.origin !== "reconciliation" &&
      !isDataLabel(transaction.category.label, "data.cat.reconcile")
  );
}

export function toNumber(value: string): number {
  const parsed = Number(String(value).replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Сколько остаётся основной категории, когда остальные части вписаны. */
export function splitRemainder(total: string, parts: ReadonlyArray<{ amount: string }>): number {
  const rest = parts.reduce((sum, part) => sum - toNumber(part.amount), toNumber(total));
  return Math.round(rest * 100) / 100;
}

// Shortcuts only select a category. Saving, payment links and draft handling
// go through exactly the same controls as the full picker.
export function categoryShortcuts(
  categories: CategoryOption[],
  ledger: TransactionsPageData | null,
  type: QuickAddType
) {
  if (type === "TRANSFER") return [];
  const eligible = categories.filter(
    (c) =>
      c.kind === type &&
      !isTransferCategoryLabel(c.label) &&
      !isDataLabel(c.label, "data.cat.reconcile")
  );
  const byId = new Map(eligible.map((c) => [c.id, c]));
  const recent = new Set<string>();
  for (const tx of ledger?.transactions ?? []) {
    if (
      tx.type === type &&
      !isTransfer(tx) &&
      tx.origin !== "reconciliation" &&
      byId.has(tx.category.id)
    )
      recent.add(tx.category.id);
    if (recent.size === 3) break;
  }
  for (const category of eligible) {
    if (recent.size === 3) break;
    recent.add(category.id);
  }
  return Array.from(recent, (id) => byId.get(id)!);
}
