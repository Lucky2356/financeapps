import type { TransactionRow } from "@/types/finance";
import { isDataLabel } from "@/lib/i18n/data-text";

// Moving money between your own accounts is not income and not spending — the
// total you own does not change. The app records it as a pair of ordinary
// operations (one out, one in) so both balances move, which is right for the
// balances and wrong for every total built on top of them: a month with a large
// transfer showed "Переводы" as the biggest category on both sides at once.
//
// Rows created since 1.10.0 carry `transferId`. Older ones only have the marker
// the transfer writer left in the description, so both are recognised here.

/**
 * The category both halves of a transfer are filed under. The pair has to live
 * somewhere, and this is the name the transfer writer creates on first use — so
 * screens that list every category (plan/fact) can leave it out when transfers
 * are not being counted.
 */
export const TRANSFER_CATEGORY_LABEL = "Переводы";

/**
 * Ключ того же имени в словаре данных. TRANSFER_CATEGORY_LABEL — русский
 * образец; заводится категория на языке интерфейса, а узнаётся под любым из
 * имён: книгу, где «Переводы» завёл русский ноутбук, ведёт и английский
 * телефон — и его «Transfers» должны лечь туда же, а не рядом.
 */
export const TRANSFER_CATEGORY_KEY = "data.cat.transfers";

/** Имя категории — одно из имён категории переводов, на любом языке. */
export function isTransferCategoryLabel(label: string | null | undefined): boolean {
  return isDataLabel(label, TRANSFER_CATEGORY_KEY);
}

const LEGACY_MARKER = /\[transfer:[^\]]+\]/;

/** Keep legacy pairing metadata out of the label and the editable text. */
export function displayDescription(value?: string | null) {
  return value?.replace(/\[transfer:[^\]]+\]/g, "").trim() || "";
}

export function isTransfer(row: Pick<TransactionRow, "description"> & { transferId?: string }) {
  if (row.transferId) return true;
  return typeof row.description === "string" && LEGACY_MARKER.test(row.description);
}

/** Which transfer a row is half of — by `transferId`, or the legacy marker. */
export function transferKeyOf(
  row: Pick<TransactionRow, "description"> & { transferId?: string }
): string | null {
  if (row.transferId) return row.transferId;
  const marker =
    typeof row.description === "string" ? /\[transfer:([^\]]+)\]/.exec(row.description) : null;
  return marker ? marker[1] : null;
}

/** The same rows with both halves of every transfer removed. */
export function withoutTransfers<T extends Pick<TransactionRow, "description">>(rows: T[]): T[] {
  return rows.filter((row) => !isTransfer(row));
}

/**
 * Rows to count in a total, given the reader's choice. Keeping the decision in
 * one function means a screen cannot forget to honour the setting.
 */
export function countableRows<T extends Pick<TransactionRow, "description">>(
  rows: T[],
  includeTransfers: boolean
): T[] {
  return rows.filter(row => !("investmentSale" in row && row.investmentSale) &&
    (includeTransfers || !isTransfer(row)));
}
