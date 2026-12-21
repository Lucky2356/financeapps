// Два устройства могут получить один остаток как после одной общей покупки,
// так и после двух разных. Список операций уже слит по id. Сверяем с ним
// только те изменения, которые полностью объясняются движениями обеих сторон.
// Ручные остатки, неизвестный курс и старые книги оставляем обычному слиянию.
import { byId, indexRows, sameRow } from "@/lib/sync/row-stamps";

type Book = Record<string, unknown>;
type Row = Record<string, unknown>;

function cents(amount: unknown): number {
  return typeof amount === "number" ? Math.round(amount * 100) : NaN;
}

function changes(base: Book, book: Book) {
  const accounts = new Map<string, number>();
  const goals = new Map<string, number>();
  const liabilities = new Map<string, number>();
  function add(map: Map<string, number>, id: unknown, delta: number) {
    if (typeof id === "string") map.set(id, (map.get(id) ?? 0) + delta);
  }

  // Считаем только разницу. Так старый платёж без debtApplied или валютное
  // пополнение до последнего обмена не мешают сверить новые движения.
  function compare(field: string, post: (row: Row, sign: number) => void, nested = false) {
    const get = (source: Book) =>
      nested ? (source.investments as Row | undefined)?.[field] : source[field];
    const earlier = indexRows(get(base), byId);
    const later = indexRows(get(book), byId);
    for (const [id, row] of earlier) {
      const current = later.get(id);
      if (current && sameRow(row, current)) continue;
      post(row, -1);
      if (current) post(current, 1);
    }
    for (const [id, row] of later) if (!earlier.has(id)) post(row, 1);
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

export function reconcileBalances(base: Book, mine: Book, theirs: Book, merged: Book) {
  const books = [base, mine, theirs, merged];
  let flows: ReturnType<typeof changes>[] | undefined;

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
      if (!start || !here || !there) return row;
      // An unchanged balance does not mean unchanged activity. Both devices
      // may have posted the same scheduled payment while one also recorded
      // an equal income. Reconcile the merged movements even for a net zero.
      if (start.currency !== here.currency || start.currency !== there.currency) return row;
      if (name === "goals" && books.some((book) => book.currency !== base.currency)) return row;

      flows ??= [mine, theirs, merged].map((book) => changes(base, book));
      const [left, right, result] = flows.map((flow) => flow[name].get(id) ?? 0);
      const opening = cents(start[field]);
      if (opening + left !== cents(here[field]) || opening + right !== cents(there[field])) {
        return row;
      }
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
