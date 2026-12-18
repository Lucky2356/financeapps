import type { LocalState } from "@/lib/api/local/state";
import { reopenPaidMonth } from "@/lib/api/local/debts";
import { saleIds } from "@/lib/api/local/money";
import { reverseTransaction } from "@/lib/api/local/ledger";
import { transferKeyOf, isTransferCategoryLabel } from "@/lib/transactions/transfers";
import { apiText } from "@/lib/i18n/api-text";

type Change = { id: string; from: string; categoryId: string; description: string | null };

// Меняем только категорию. Пока человек ждал ответ ИИ, сумма и другие поля
// могли прийти с другого устройства, а описание или категория — устареть.
export function categorizeRows(state: LocalState, body: unknown) {
  const { changes } = body as { changes: Change[] };
  const wanted = new Map(changes.map((change) => [change.id, change]));
  const categories = new Map(state.categories.map((row) => [row.id, row]));
  const active = new Set(state.accounts.filter((a) => !a.isArchived).map((a) => a.id));
  let applied = 0;
  state.transactions = state.transactions.map((row) => {
    const change = wanted.get(row.id);
    if (!change || change.from !== row.category.id || change.description !== row.description)
      return row;
    const category = categories.get(change.categoryId);
    if (
      !category ||
      category.kind !== row.type ||
      category.id === row.category.id ||
      !active.has(row.account.id) ||
      transferKeyOf(row) ||
      isTransferCategoryLabel(category.label)
    ) return row;
    applied++;
    const { id, label, color, icon } = category;
    return { ...row, category: { id, label, color, ...(icon ? { icon } : {}) } };
  });
  return { applied, skipped: wanted.size - applied };
}

// Одна и та же выборка для подтверждения и записи. Перевод и чек могут
// пересекаться, если одну из частей покупки связали с другой операцией.
export function deletionIds(state: LocalState, selected: readonly string[]) {
  const ids = new Set(selected);
  const links = new Map<string, string[]>();
  const byId = new Map<string, string[]>();
  for (const row of state.transactions) {
    const transfer = transferKeyOf(row);
    const keys: string[] = [];
    if (transfer) keys.push("t:" + transfer);
    if (row.splitGroupId) keys.push("s:" + row.splitGroupId);
    if (!keys.length) continue;
    byId.set(row.id, keys);
    for (const key of keys) {
      const group = links.get(key) ?? [];
      group.push(row.id);
      links.set(key, group);
    }
  }
  for (const id of ids) {
    for (const key of byId.get(id) ?? []) {
      for (const other of links.get(key) ?? []) ids.add(other);
      links.delete(key);
    }
  }
  return state.transactions.filter((row) => ids.has(row.id)).map((row) => row.id);
}

export function deleteRows(state: LocalState, body: unknown) {
  const { selected, confirmed } = body as { selected: string[]; confirmed: string[] };
  const ids = new Set(deletionIds(state, selected));
  if (
    ids.size !== confirmed.length ||
    ids.size !== new Set(confirmed).size ||
    confirmed.some((id) => !ids.has(id))
  )
    throw new Error(apiText("tx.bulk.changed"));
  const archived = new Set(state.accounts.filter((a) => a.isArchived).map((a) => a.id));
  const rows = state.transactions.filter((row) => ids.has(row.id));
  const protectedIds = saleIds(state);
  if (rows.some((row) => protectedIds.has(row.id)))
    throw new Error(apiText("api.inv.linkedSale"));
  if (rows.some((row) => transferKeyOf(row) && archived.has(row.account.id)))
    throw new Error(apiText("api.transfer.archived"));
  state.transactions = state.transactions.filter((row) => !ids.has(row.id));
  for (const row of rows) reverseTransaction(state, row);
  for (const row of rows) reopenPaidMonth(state, row);
  return { removed: rows.length };
}
