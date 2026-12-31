// Черновик быстрого добавления. Телефон звонит, приходит уведомление, палец
// промахивается мимо окна — и набранная сумма с описанием пропадает. Пока окно
// закрыто не записью, содержимое откладывается, и следующее открытие в течение
// получаса возвращает его.

import { isSupportedCurrency } from "@/lib/currency";

export type QuickDraftType = "INCOME" | "EXPENSE" | "TRANSFER";

export type QuickDraft = {
  v: 1;
  /** Когда отложен, мс с 1970. */
  savedAt: number;
  type: QuickDraftType;
  amount: string;
  entryCurrency?: string;
  pair?: string;
  rate?: string;
  categoryId: string;
  accountId: string;
  accountCurrency?: string;
  toAccountCurrency?: string;
  /** Empty string means a legacy draft with unknown currency. */
  reviewCurrency?: string;
  toAccountId?: string;
  splitParts?: { categoryId: string; amount: string }[];
  description: string;
  tags: string;
  /** Дата операции на момент закрытия. */
  date: string;
};

export const DRAFT_KEY = "quick-add-draft";
/** Полчаса: дольше — уже не «не дописал», а другое дело. */
export const DRAFT_MAX_AGE_MS = 30 * 60 * 1000;

const TYPES: readonly string[] = ["INCOME", "EXPENSE", "TRANSFER"];

/** Есть ли что откладывать: пустой диалог, закрытый крестиком, черновика не оставляет. */
export function hasContent(
  draft: Pick<QuickDraft, "amount" | "description" | "tags" | "splitParts" | "toAccountId" | "rate" | "pair">
): boolean {
  return Boolean(
    draft.amount.trim() || draft.description.trim() || draft.tags.trim() ||
    (draft.pair && draft.rate?.trim()) || draft.toAccountId ||
    draft.splitParts?.some(part => part.categoryId || part.amount.trim())
  );
}

export function encodeDraft(draft: QuickDraft): string {
  return JSON.stringify(draft);
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Разобрать сохранённое. Мусор, устаревшее и пустое — `null`. */
export function readDraft(raw: string | null, now: number): QuickDraft | null {
  if (!raw) return null;
  let parsed: Partial<QuickDraft>;
  try {
    parsed = JSON.parse(raw) as Partial<QuickDraft>;
  } catch {
    return null;
  }
  if (parsed?.v !== 1 || typeof parsed.savedAt !== "number") return null;
  if (now - parsed.savedAt > DRAFT_MAX_AGE_MS || parsed.savedAt > now + 60_000) return null;
  const type = TYPES.includes(String(parsed.type)) ? (parsed.type as QuickDraftType) : "EXPENSE";
  const draft: QuickDraft = {
    v: 1,
    savedAt: parsed.savedAt,
    type,
    amount: text(parsed.amount),
    ...(parsed.entryCurrency ? { entryCurrency: text(parsed.entryCurrency) } : {}),
    ...(parsed.pair ? { pair: text(parsed.pair), rate: text(parsed.rate) } : {}),
    categoryId: text(parsed.categoryId),
    accountId: text(parsed.accountId),
    ...(isSupportedCurrency(text(parsed.accountCurrency)) ? { accountCurrency: parsed.accountCurrency } : {}),
    ...(isSupportedCurrency(text(parsed.toAccountCurrency)) ? { toAccountCurrency: parsed.toAccountCurrency } : {}),
    ...(typeof parsed.reviewCurrency === "string" ? { reviewCurrency: parsed.reviewCurrency } : {}),
    description: text(parsed.description),
    tags: text(parsed.tags),
    date: text(parsed.date)
  };
  if (type === "TRANSFER" && text(parsed.toAccountId)) draft.toAccountId = text(parsed.toAccountId);
  if (type !== "TRANSFER" && Array.isArray(parsed.splitParts) && parsed.splitParts.length) {
    draft.splitParts = parsed.splitParts.map(part => ({
      categoryId: text(part?.categoryId),
      amount: text(part?.amount)
    }));
  }
  return hasContent(draft) ? draft : null;
}

/** Never apply a different account's units to previously entered amounts. */
export function draftAccounts(
  draft: QuickDraft,
  accounts: readonly { id: string; currency: string; isArchived?: boolean }[]
) {
  const valid = (id?: string, currency?: string) =>
    Boolean(id && currency && accounts.some(a => a.id === id && !a.isArchived && a.currency === currency));
  const transfer = draft.type === "TRANSFER";
  const original = (transfer ? "" : draft.entryCurrency) || draft.accountCurrency || "";
  const changed = !valid(draft.accountId, draft.accountCurrency) ||
    (transfer && Boolean(draft.toAccountId) && !valid(draft.toAccountId, draft.toAccountCurrency));
  return {
    accountId: changed ? "" : draft.accountId,
    toAccountId: changed || !transfer ? "" : draft.toAccountId ?? "",
    entryCurrency: transfer ? "" : original,
    reviewCurrency: draft.reviewCurrency ?? (changed ? original : null)
  };
}

const day = (ms: number) => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

/**
 * Дата из черновика — только если он отложен сегодня: вчерашняя «сегодня» из
 * черновика превратила бы новую трату в старую.
 */
export function draftDate(draft: QuickDraft, now: number): string | null {
  return draft.date && day(draft.savedAt) === day(now) ? draft.date : null;
}
