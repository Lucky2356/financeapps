// Два устройства могут получить один остаток как после одной общей покупки,
// так и после двух разных. Список операций уже слит по id. Сверяем с ним
// только те изменения, которые полностью объясняются движениями обеих сторон.
// Неоднозначные ручные правки отсекает checkMoneyMerge до изменения книги.
import { byId, indexRows, sameRow } from "@/lib/sync/row-stamps";

type Book = Record<string, unknown>;
type Row = Record<string, unknown>;

function cents(amount: unknown): number {
  return typeof amount === "number" ? Math.round(amount * 100) : NaN;
}

type Field = "transactions" | "purchaseDebits" | "goalMovements";
type Inspect = (
  field: Field,
  previous: Row | undefined,
  current: Row | undefined,
  peer: Row | undefined
) => void;

export function movementChanges(base: Book, book: Book, other?: Book, inspect?: Inspect) {
  const accounts = new Map<string, number>();
  const goals = new Map<string, number>();
  const liabilities = new Map<string, number>();
  function add(map: Map<string, number>, id: unknown, delta: number) {
    if (typeof id === "string") map.set(id, (map.get(id) ?? 0) + delta);
  }

  // Считаем только разницу. Так старый платёж без debtApplied или валютное
  // пополнение до последнего обмена не мешают сверить новые движения.
  function compare(field: Field, post: (row: Row, sign: number) => void, nested = false) {
    const get = (source: Book) =>
      nested ? (source.investments as Row | undefined)?.[field] : source[field];
    const earlier = indexRows(get(base), byId);
    const later = indexRows(get(book), byId);
    let peers: Map<string, Row> | undefined;
    function peer(id: string) {
      if (other) peers ??= indexRows(get(other), byId);
      return peers?.get(id);
    }
    for (const [id, row] of earlier) {
      const current = later.get(id);
      if (current && sameRow(row, current)) continue;
      inspect?.(field, row, current, peer(id));
      post(row, -1);
      if (current) post(current, 1);
    }
    for (const [id, row] of later) {
      if (earlier.has(id)) continue;
      inspect?.(field, undefined, row, peer(id));
      post(row, 1);
    }
  }

  compare(
    "purchaseDebits",
    (item, sign) => {
      if (!item.reversedOn) add(accounts, item.accountId, -sign * cents(item.amount));
    },
    true
  );

  compare("transactions", (tx, sign) => {
    const amount = sign * cents(tx.amount);
    const expense = tx.type === "EXPENSE";
    const account = tx.account as Row | undefined;
    add(accounts, account?.id, expense ? -amount : tx.type === "INCOME" ? amount : NaN);
    if (expense && tx.liabilityId) add(liabilities, tx.liabilityId, -sign * cents(tx.debtApplied));
  });

  const cards = indexRows(book.accounts, byId);
  compare("goalMovements", (move, sign) => {
    const amount = sign * cents(move.amount);
    add(goals, move.goalId, amount);
    if (typeof move.accountId !== "string") return;
    const currency = cards.get(move.accountId)?.currency;
    if (move.accountCurrency === currency && typeof move.accountDelta === "number") {
      add(accounts, move.accountId, sign * cents(move.accountDelta));
      return;
    }
    // Для старых книг исторический курс неизвестен.
    add(accounts, move.accountId, currency === book.currency ? -amount : NaN);
  });
  return { accounts, goals, liabilities };
}

// Только доля платежа, ушедшая на основной долг, ограничена остатком.
// Денежная операция остаётся целой. При повторном слиянии порядок тот же.
function trimExcess(base: Book, merged: Book, id: string, excess: number) {
  const prior = indexRows(base.transactions, byId);
  const rows = indexRows(merged.transactions, byId);
  const applied = new Map<string, number>();
  const newest = [...rows.entries()]
    .filter(([, tx]) => tx.liabilityId === id && tx.type === "EXPENSE" && cents(tx.debtApplied) > 0)
    .sort(([a, x], [b, y]) => {
      const left = [x.date, x.createdAt, a].join("/");
      const right = [y.date, y.createdAt, b].join("/");
      return left === right ? 0 : left < right ? 1 : -1;
    });
  for (const [key, tx] of newest) {
    const was = prior.get(key);
    const original = was?.liabilityId === id ? cents(was.debtApplied) : 0;
    const amount = cents(tx.debtApplied);
    if (!Number.isSafeInteger(original) || amount <= original) continue;
    const cut = Math.min(amount - original, excess);
    applied.set(key, (amount - cut) / 100);
    excess -= cut;
    if (!excess) break;
  }
  if (excess) return false;
  merged.transactions = (merged.transactions as Row[]).map((tx) =>
    typeof tx.id === "string" && applied.has(tx.id)
      ? { ...tx, debtApplied: applied.get(tx.id) }
      : tx
  );
  return true;
}

type Flows = ReturnType<typeof movementChanges>;
export function reconcileBalances(
  base: Book,
  mine: Book,
  theirs: Book,
  merged: Book,
  inputs?: Flows[]
) {
  const books = [base, mine, theirs, merged];
  let flows: Flows[] | undefined;

  for (const name of ["accounts", "goals", "liabilities"] as const) {
    const rows = merged[name];
    if (!Array.isArray(rows) || !rows.length) continue;
    const field = name === "goals" ? "currentAmount" : "balance";
    const [before, local, remote] = books.slice(0, 3).map((book) => indexRows(book[name], byId));
    merged[name] = rows.map((row: Row) => {
      if (typeof row.id !== "string") return row;
      const id = row.id;
      const start = before.get(id);
      const here = local.get(id);
      const there = remote.get(id);
      if (!here || !there) return row;
      if (name === "accounts" && (here.isArchived || there.isArchived) && !row.isArchived)
        row = { ...row, isArchived: true, archivedOn: here.archivedOn ?? there.archivedOn };
      // An unchanged balance does not mean unchanged activity. Both devices
      // may have posted the same scheduled payment while one also recorded
      // an equal income. Reconcile the merged movements even for a net zero.
      if (here.currency !== there.currency || (start && start.currency !== here.currency))
        return row;
      if (
        name === "goals" &&
        (start ? books : books.slice(1)).some((book) => book.currency !== mine.currency)
      )
        return row;

      flows ??= [
        ...(inputs ?? [movementChanges(base, mine), movementChanges(base, theirs)]),
        movementChanges(base, merged)
      ];
      const [left, right, result] = flows.map((flow) => flow[name].get(id) ?? 0);
      const localOpening = cents(here[field]) - left;
      const remoteOpening = cents(there[field]) - right;
      let opening = cents(start?.[field]);
      if (name === "accounts" || name === "liabilities" || !start) {
        // On first contact two matching implied openings are enough. With
        // a baseline, checkMoneyMerge has ruled out competing adjustments.
        if (localOpening === remoteOpening) opening = localOpening;
        else if (localOpening === opening) opening = remoteOpening;
        else if (remoteOpening === opening) opening = localOpening;
        else return row;
      } else if (localOpening !== opening || remoteOpening !== opening) return row;
      const value = opening + result;
      if (!Number.isSafeInteger(value)) return row;
      if (value < 0 && name !== "accounts") {
        if (name === "liabilities" && trimExcess(base, merged, id, -value))
          return { ...row, balance: 0 };
        return row;
      }
      return value / 100 === row[field] ? row : { ...row, [field]: value / 100 };
    });
  }
}
