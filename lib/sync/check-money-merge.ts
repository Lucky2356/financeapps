import { apiText } from "@/lib/i18n/api-text";
import { isDataLabel } from "@/lib/i18n/data-text";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { byId, indexRows } from "@/lib/sync/row-stamps";

type Row = Record<string, unknown>;
type Book = {
  accounts?: unknown;
  transactions?: unknown;
  goals?: unknown;
  goalMovements?: unknown;
  importBatches?: unknown;
};

function pauseMoneyMerge(reason: "archive" | "goal" | "statement" | "reconcile"): never {
  throw new MergeBlockedError(apiText("api.merge." + reason));
}

// A transfer on archive, a statement and a reconciliation describe existing
// money. Two independent IDs do not prove these movements happened twice.
// Never match ordinary purchases by amount or description.
function changes(book: Book, other: Book, base: Book) {
  function additions(field: "transactions" | "goalMovements") {
    const seen = new Set<string>();
    for (const source of [base, other]) {
      if (!Array.isArray(source[field])) continue;
      for (const item of source[field]) if (typeof item?.id === "string") seen.add(item.id);
    }
    const rows: Row[] = Array.isArray(book[field]) ? book[field] : [];
    return rows.filter((row) => typeof row?.id === "string" && !seen.has(row.id));
  }
  const banks = indexRows(book.accounts, byId);
  const known = indexRows(base.accounts, byId);
  const otherBanks = indexRows(other.accounts, byId);
  const imported = new Set<string>();
  if (Array.isArray(book.importBatches)) {
    for (const batch of book.importBatches) {
      if (Array.isArray(batch?.transactionIds))
        for (const key of batch.transactionIds) imported.add(key);
    }
  }
  const statements = new Set<string>(),
    reconciled = new Set<string>();
  const touched = new Set<string>();
  for (const row of additions("transactions")) {
    const accountId = (row.account as Row | undefined)?.id;
    if (typeof accountId !== "string") continue;
    touched.add(accountId);
    const label = (row.category as Row | undefined)?.label;
    if (
      row.origin === "reconciliation" ||
      (!row.origin && typeof label === "string" && isDataLabel(label, "data.cat.reconcile"))
    )
      reconciled.add(accountId);
    if (row.origin !== "statement" && !imported.has(String(row.id))) continue;
    const bank = banks.get(accountId);
    const identity =
      known.has(accountId) || otherBanks.has(accountId) || !bank
        ? accountId
        : [String(bank.name).trim().toLowerCase(), bank.currency];
    statements.add(
      JSON.stringify([
        identity,
        row.type,
        row.amount,
        String(row.date).slice(0, 10),
        row.description ?? ""
      ])
    );
  }
  const moved = new Map<string, number>();
  for (const move of additions("goalMovements")) {
    if (typeof move.accountId === "string") touched.add(move.accountId);
    if (typeof move.goalId === "string")
      moved.set(move.goalId, (moved.get(move.goalId) ?? 0) + Math.round(Number(move.amount) * 100));
  }
  return { banks, touched, statements, reconciled, moved, goals: indexRows(book.goals, byId) };
}

export function checkMoneyMerge(base: Book | null, mine: Book, theirs: Book) {
  if (!mine.accounts && !theirs.accounts && !mine.goalMovements && !theirs.goalMovements) return;
  const left = changes(mine, theirs, base ?? {});
  const right = changes(theirs, mine, base ?? {});
  const accounts = indexRows(base?.accounts, byId);
  const goals = indexRows(base?.goals, byId);
  for (const [a, b] of [
    [left, right],
    [right, left]
  ]) {
    for (const id of a.touched) {
      if (b.reconciled.has(id)) pauseMoneyMerge("reconcile");
      if (
        b.banks.get(id)?.isArchived &&
        !accounts.get(id)?.isArchived &&
        (base ? accounts.has(id) : b.touched.has(id))
      )
        pauseMoneyMerge("archive");
    }
    for (const [id, delta] of a.moved) {
      const current = b.goals.get(id);
      if (!current && (goals.has(id) || b.moved.has(id))) pauseMoneyMerge("goal");
      if (current && b.moved.has(id) && Math.round(Number(current.currentAmount) * 100) + delta < 0)
        pauseMoneyMerge("goal");
    }
  }
  for (const key of left.statements) if (right.statements.has(key)) pauseMoneyMerge("statement");
}
