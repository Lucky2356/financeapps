import { apiText } from "@/lib/i18n/api-text";
import { isDataLabel } from "@/lib/i18n/data-text";
import { movementChanges } from "@/lib/sync/reconcile-balances";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { byId, indexRows, sameRow } from "@/lib/sync/row-stamps";

type Row = Record<string, unknown>;
type Book = {
  accounts?: unknown;
  transactions?: unknown;
  goals?: unknown;
  liabilities?: unknown;
  goalMovements?: unknown;
  importBatches?: unknown;
  investments?: unknown;
};

function pauseMoneyMerge(
  reason: "archive" | "goal" | "statement" | "reconcile" | "debit" | "entry" | "loan"
): never {
  throw new MergeBlockedError(apiText("api.merge." + reason));
}

// A transfer on archive, a statement and a reconciliation describe existing
// money. Two independent IDs do not prove these movements happened twice.
// Never match ordinary purchases by amount or description.
function changes(book: Book, other: Book, base: Book | null) {
  const banks = indexRows(book.accounts, byId);
  const known = indexRows(base?.accounts, byId);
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
  const payments = new Set<string>();
  const moved = new Map<string, number>();
  const account = (row?: Row) => (row?.account as Row | undefined)?.id;
  function touch(id: unknown) {
    if (typeof id === "string") touched.add(id);
  }
  function markTransaction(row?: Row) {
    if (!row) return;
    const id = account(row);
    if (typeof id !== "string") return;
    touch(id);
    const label = (row.category as Row | undefined)?.label;
    if (
      row.origin === "reconciliation" ||
      (!row.origin && typeof label === "string" && isDataLabel(label, "data.cat.reconcile"))
    )
      reconciled.add(id);
  }
  function moveGoal(row: Row | undefined, sign: number) {
    if (!row || typeof row.goalId !== "string") return;
    moved.set(
      row.goalId,
      (moved.get(row.goalId) ?? 0) + sign * Math.round(Number(row.amount) * 100)
    );
  }
  // Inspect the same before/after pairs used to calculate balances. A shared
  // posting is already known to both devices. A move affects BOTH accounts.
  const flows = movementChanges(base ?? {}, book, other, (field, old, row, peer) => {
    if (field === "purchaseDebits") {
      const active = (item?: Row) => (item?.reversedOn ? undefined : item);
      const same = (item?: Row) =>
        active(row)?.amount === active(item)?.amount &&
        active(row)?.accountId === active(item)?.accountId;
      if (same(peer)) return;
      if (!base && peer && row) pauseMoneyMerge("debit");
      if (same(old)) return;
      touch(active(old)?.accountId);
      touch(active(row)?.accountId);
      return;
    }
    if (field === "goalMovements") {
      const same = (item?: Row) =>
        row?.amount === item?.amount &&
        row?.goalId === item?.goalId &&
        row?.accountId === item?.accountId &&
        row?.accountDelta === item?.accountDelta &&
        row?.accountCurrency === item?.accountCurrency;
      if (same(old) || same(peer)) return;
      touch(old?.accountId);
      touch(row?.accountId);
      moveGoal(old, -1);
      moveGoal(row, 1);
      return;
    }
    const samePayment = (item?: Row) =>
      item?.liabilityId === row?.liabilityId && item?.debtApplied === row?.debtApplied;
    if (!samePayment(old) && !samePayment(peer)) {
      if (typeof old?.liabilityId === "string") payments.add(old.liabilityId);
      if (typeof row?.liabilityId === "string") payments.add(row.liabilityId);
    }
    const same = (item?: Row) =>
      account(row) === account(item) && row?.type === item?.type && row?.amount === item?.amount;
    if (same(old) || same(peer)) return;
    if (!base && row && peer && typeof account(row) === "string") pauseMoneyMerge("entry");
    markTransaction(old);
    markTransaction(row);
    const accountId = account(row);
    if (!row || old || peer || typeof accountId !== "string") return;
    if (row.origin !== "statement" && !imported.has(String(row.id))) return;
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
  });
  return {
    banks,
    touched,
    statements,
    reconciled,
    moved,
    flows,
    payments,
    loans: indexRows(book.liabilities, byId),
    goals: indexRows(book.goals, byId)
  };
}

export function checkMoneyMerge(base: Book | null, mine: Book, theirs: Book) {
  if (
    !mine.accounts &&
    !theirs.accounts &&
    !mine.goalMovements &&
    !theirs.goalMovements &&
    !mine.liabilities &&
    !theirs.liabilities
  )
    return;
  const left = changes(mine, theirs, base);
  const right = changes(theirs, mine, base);
  const accounts = indexRows(base?.accounts, byId);
  const goals = indexRows(base?.goals, byId);
  const loans = indexRows(base?.liabilities, byId);
  for (const [id, here] of left.loans) {
    const there = right.loans.get(id);
    if (!there) continue;
    const start = loans.get(id);
    const a = Math.round(Number(here.balance) * 100) - (left.flows.liabilities.get(id) ?? 0);
    const b = Math.round(Number(there.balance) * 100) - (right.flows.liabilities.get(id) ?? 0);
    const opening = Math.round(Number(start?.balance) * 100);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) continue;
    if (
      a !== b &&
      (!start ||
        (a !== opening && b !== opening) ||
        (a !== opening && right.payments.has(id)) ||
        (b !== opening && left.payments.has(id)))
    )
      pauseMoneyMerge("loan");
  }
  for (const [id, here] of left.banks) {
    const there = right.banks.get(id);
    if (!there) continue;
    const start = accounts.get(id);
    if (!start) {
      // An additive backup merge keeps the local account but copies the
      // incoming transfer. Without a common ancestor we cannot infer intent.
      if (Boolean(here.isArchived) !== Boolean(there.isArchived)) pauseMoneyMerge("archive");
      const opening = (row: Row, flow: number) => Math.round(Number(row.balance) * 100) - flow;
      const a = opening(here, left.flows.accounts.get(id) ?? 0);
      const b = opening(there, right.flows.accounts.get(id) ?? 0);
      if (
        here.currency !== there.currency ||
        (Number.isSafeInteger(a) && Number.isSafeInteger(b) && a !== b)
      )
        pauseMoneyMerge("reconcile");
      continue;
    }
    const residual = (row: Row, flow: number) =>
      Math.round(Number(row.balance) * 100) - Math.round(Number(start.balance) * 100) - flow;
    const a = residual(here, left.flows.accounts.get(id) ?? 0);
    const b = residual(there, right.flows.accounts.get(id) ?? 0);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) continue;
    // The part not explained by entries is a direct balance edit. It is
    // an absolute observation and must not be added to a second adjustment.
    if (a !== b && a && b) pauseMoneyMerge("reconcile");
    if (a !== b || left.touched.has(id) || right.touched.has(id)) {
      if (a) {
        left.touched.add(id);
        left.reconciled.add(id);
      }
      if (b) {
        right.touched.add(id);
        right.reconciled.add(id);
      }
    }
  }
  for (const [a, b] of [
    [left, right],
    [right, left]
  ]) {
    for (const id of a.payments) {
      const was = loans.get(id);
      const current = b.loans.get(id);
      if (
        was &&
        (!current || was.currency !== current.currency || was.settledAt !== current.settledAt)
      )
        pauseMoneyMerge("loan");
    }
    for (const id of a.touched) {
      if (b.reconciled.has(id)) pauseMoneyMerge("reconcile");
      if (b.banks.get(id)?.isArchived && (accounts.has(id) || a.banks.has(id)))
        pauseMoneyMerge("archive");
      if (accounts.has(id) && !b.banks.has(id)) pauseMoneyMerge("archive");
    }
    for (const [id, delta] of a.moved) {
      const current = b.goals.get(id);
      const previous = goals.get(id);
      if (current && !a.goals.has(id) && (!previous || !sameRow(current, previous)))
        pauseMoneyMerge("goal");
      if (!current && (goals.has(id) || b.moved.has(id))) pauseMoneyMerge("goal");
      if (current && b.moved.has(id) && Math.round(Number(current.currentAmount) * 100) + delta < 0)
        pauseMoneyMerge("goal");
    }
  }
  for (const key of left.statements) if (right.statements.has(key)) pauseMoneyMerge("statement");
  return [left.flows, right.flows];
}
