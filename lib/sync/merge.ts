// Слияние двух книг.
//
// Добавленное на телефоне и добавленное на компьютере должно объединиться само
// и без вопросов — это девять случаев расхождения из десяти. Спор остаётся
// только там, где одну и ту же строку правили в двух местах; там решать за
// человека нельзя, и здесь этого не делается.
//
// ОСНОВА. Слияние трёхстороннее: своя книга, чужая и ОСНОВА — та версия,
// которую это устройство последней видело на сервере. Без основы отличить «я
// добавил» от «они удалили» невозможно в принципе, и любая догадка однажды
// выбросит чужую работу.
//
// Что основа действительно является общим предком, следует из договора, а не из
// надежды: сервер принимает запись только поверх известной версии (см.
// lib/sync/protocol), поэтому цепочка версий на нём — прямая. Значит, что бы
// сейчас на сервере ни лежало, оно происходит от той версии, которую мы видели
// последней. Это и есть определение общего предка.
//
// ОСНОВЫ МОЖЕТ НЕ БЫТЬ — первая встреча с сервером, или книгу на устройстве
// чистили. Тогда работают следы удалений: чужой след говорит «эту строку у нас
// убрали», а не «у вас ещё не завелась». Основа и следы прикрывают друг друга,
// и держать стоит оба.
//
// ЧЕГО ЗДЕСЬ НЕТ. Автоматического разрешения спора «правка против удаления» в
// пользу удаления. Когда на одном устройстве строку правили, а на другом
// удалили, слияние оставляет строку и заносит случай в спорные. Лишняя строка
// видна, и её удалят второй раз за секунду; пропавшая правка не видна никак.

import { checkMoneyMerge } from "@/lib/sync/check-money-merge";
import { getClientLocale } from "@/lib/i18n/client-locale";
import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { isSupportedCurrency } from "@/lib/currency";
import { combinePurchases } from "@/lib/sync/portfolio-merge";
import { checkUnbasedSales, reconcileSales } from "@/lib/sync/reconcile-sales";
import { reconcileBalances } from "@/lib/sync/reconcile-balances";
import { consistentTransfer } from "@/lib/transactions/fx";
import { transferKeyOf } from "@/lib/transactions/transfers";
import {
  DELETIONS_FIELD,
  indexRows,
  isTombstone,
  sameRow,
  sameValue,
  STAMP_FIELD,
  STAMPED,
  type Identity,
  type Tombstone
} from "@/lib/sync/row-stamps";

type Book = Record<string, unknown>;
type Row = Record<string, unknown>;

/** Спорная строка: правили в двух местах, и выбрать должен человек. */
export type RowConflict = {
  collection: string;
  key: string;
  /** Что здесь. null — здесь её удалили. */
  mine: Row | null;
  /** Что на другом устройстве. null — там её удалили. */
  theirs: Row | null;
  /** Что легло в книгу сейчас, до решения человека. */
  chosen: "mine" | "theirs";
};

export type MergeReport = {
  state: Book;
  conflicts: RowConflict[];
  /**
   * Отличается ли слитое от чужого. Нет — отправлять обратно нечего, и это
   * единственное, что отделяет синхронизацию от вечного пинг-понга, в котором
   * два устройства перекидывают одну книгу друг другу без остановки.
   */
  differs: boolean;
};

/** Состояние строки на одной стороне относительно основы. */
type Side = { kind: "present"; row: Row } | { kind: "deleted" } | { kind: "absent" };

/**
 * Списки, которые сливаются объединением по своему опознанию, но строками книги
 * не считаются и отметок времени не носят.
 *
 * `investments.portfolio` и `investments.watchlist` — настоящие данные человека
 * (бумаги, количество, цена покупки), и терять их при расхождении нельзя.
 * Остальное внутри `investments` — котировки и посчитанное по ним, оно
 * переписывается само и берётся с сервера как есть.
 */
const NESTED_ROWS: ReadonlyArray<readonly [string, string, Identity]> = [
  ["investments", "purchaseDebits", (row) => (typeof row.id === "string" ? row.id : null)],
  ["investments", "portfolio", (row) => (typeof row.ticker === "string" ? row.ticker : null)],
  ["investments", "watchlist", (row) => (typeof row.ticker === "string" ? row.ticker : null)]
];

/** Списки значений, которые просто объединяются. */
const UNIONS: readonly string[] = ["planMonths"];

/**
 * Поля, которые операции НАКАПЛИВАЮТ, а не задают.
 *
 * Это самое важное место во всём слиянии, и понято оно было не сразу. Остаток
 * на счёте — не свойство счёта, а итог всего, что по нему прошло. Купи человек
 * хлеб с телефона и бензин с компьютера, обе траты настоящие и обе обязаны
 * вычесться. Слияние «по строкам» выбрало бы одну из двух версий счёта — и
 * остаток оказался бы неверным на одну покупку. Не спорным, не подозрительным:
 * просто неверным, тихо, и человек увидел бы это месяцем позже при сверке.
 *
 * Поэтому такие поля складываются приращениями от общей основы:
 *
 *     было + (стало у меня − было) + (стало у них − было)
 *
 * Деньги при этом не теряются и не удваиваются, а спора не возникает вовсе —
 * потому что спора и нет: два человека не «правили одно и то же», они потратили
 * каждый своё.
 *
 * Без основы сложить приращения не из чего; тогда берётся версия посвежее, и
 * это записано как известное ограничение первой встречи с сервером.
 */
const SUMMED: Readonly<Record<string, readonly string[]>> = {
  accounts: ["balance"],
  goals: ["currentAmount"],
  liabilities: ["balance"]
};

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function graveId(collection: string, key: string): string {
  return JSON.stringify([collection, key]);
}

function tombstones(book: Book): Map<string, Tombstone> {
  const marks = new Map<string, Tombstone>();
  const list = book[DELETIONS_FIELD];
  if (!Array.isArray(list)) return marks;
  for (const mark of list) {
    if (isTombstone(mark)) marks.set(graveId(mark.collection, mark.key), mark);
  }
  return marks;
}

function sideOf(row: Row | undefined, deleted: boolean): Side {
  if (row) return { kind: "present", row };
  return deleted ? { kind: "deleted" } : { kind: "absent" };
}

/**
 * Тронула ли сторона эту строку по сравнению с основой.
 *
 * Отсутствие строки без следа считается удалением, а не «ничего не было»:
 * книга, дожившая с версий без следов, теряла строки молча, и вернуть их
 * обратно значило бы воскресить то, что человек убрал своими руками.
 */
function touched(side: Side, base: Row | undefined): boolean {
  if (!base) {
    // Основы нет. След удаления — это всё равно явное действие человека, и
    // считать его «ничем» нельзя: иначе удалённое на одном устройстве вернётся
    // туда с другого при первой же встрече.
    if (side.kind === "deleted") return true;
    return side.kind === "present";
  }
  if (side.kind === "present") return !sameRow(side.row, base);
  return true;
}

function stampOf(row: Row | null): number {
  const value = row?.[STAMP_FIELD];
  if (typeof value !== "string") return 0;
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : 0;
}

function rowOf(side: Side): Row | null {
  return side.kind === "present" ? side.row : null;
}

function numberAt(row: Row, field: string): number | null {
  const value = row[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Складывает приращения накопительных полей.
 *
 * Возвращает строку, только если после сложения стороны РАЗОШЛИСЬ ТОЛЬКО В НИХ.
 * Правку названия счёта на одном устройстве и переименование его же на другом
 * складывать нечем — это настоящий спор, и вернуть тут надо null.
 */
function sumDeltas(collection: string, was: Row, here: Row, there: Row): Row | null {
  const fields = SUMMED[collection];
  if (!fields) return null;

  const result: Row = { ...(stampOf(here) >= stampOf(there) ? here : there) };
  let summedAny = false;

  for (const field of fields) {
    const before = numberAt(was, field);
    const mine = numberAt(here, field);
    const theirs = numberAt(there, field);
    if (before === null || mine === null || theirs === null) continue;
    if (mine === theirs) continue;
    const sum = mine + theirs - before;
    // Never persist an invalid negative debt. Reconcile actual payment
    // contributions after the full transaction collection has been merged.
    result[field] = collection === "liabilities" ? Math.max(0, sum) : sum;
    summedAny = true;
  }

  if (!summedAny) return null;

  // Всё, кроме сложенного, обязано совпадать — иначе это спор, а не арифметика.
  const bare = (row: Row): Row => {
    const copy = { ...row };
    for (const field of fields) delete copy[field];
    return copy;
  };
  return sameRow(bare(here), bare(there)) ? result : null;
}

/**
 * Слитые строки — В ПОРЯДКЕ ЧУЖОЙ КНИГИ, свои новые — рядом с соседом по своей.
 *
 * Порядок строк ничего не значит для денег, но значит для вопроса «есть ли что
 * отправить обратно»: книги сравниваются целиком, и список из тех же строк в
 * другом порядке считается другим. Раньше слитое шло в порядке основы, и
 * операция, добавленная на другом устройстве В НАЧАЛО, у этого оказывалась в
 * конце — «отличается», отправляем. То устройство сливало обратно в порядке
 * своей основы — снова «отличается», и так без конца. Вживую это пачки
 * PUT → 409 в журнале службы от четырёх устройств разом и синхронизация, которая
 * в какой-то момент сдаётся. Взяв порядок чужой книги, слияние без своих правок
 * возвращает ровно чужую книгу, и перекидываться становится нечем.
 */
function inTheirOrder(
  merged: Map<string, Row>,
  mineRows: Map<string, Row>,
  theirsRows: Map<string, Row>
): Row[] {
  // Weave local runs around the remote anchors in a single pass.
  const after = new Map<string | null, string[]>();
  let anchor: string | null = null;
  for (const key of mineRows.keys()) {
    if (!merged.has(key)) continue;
    if (theirsRows.has(key)) anchor = key;
    else {
      const run = after.get(anchor) ?? [];
      run.push(key);
      after.set(anchor, run);
    }
  }
  const result: Row[] = [];
  const append = (key: string | null) => {
    for (const id of after.get(key) ?? []) result.push(merged.get(id)!);
  };
  append(null);
  for (const key of theirsRows.keys()) {
    if (!merged.has(key)) continue;
    result.push(merged.get(key)!);
    append(key);
  }
  for (const [key, row] of merged) if (!mineRows.has(key) && !theirsRows.has(key)) result.push(row);
  return result;
}

function transactionGroup(row: Row): string | null {
  const transfer = transferKeyOf(row as Parameters<typeof transferKeyOf>[0]);
  if (transfer) return "transfer:" + transfer;
  return typeof row.splitGroupId === "string" && row.splitGroupId ? "split:" + row.splitGroupId : null;
}

function accountId(row: Row) {
  return (row.account as { id?: string } | undefined)?.id;
}

function samePosting(a: Row, b: Row) {
  return a.type === b.type && a.amount === b.amount &&
    a.transferRate === b.transferRate && accountId(a) === accountId(b) &&
    a.date === b.date && a.liabilityId === b.liabilityId && sameValue(a.original, b.original);
}

function validTransfer(a: Row, b: Row, currencies: Map<string, unknown> | null) {
  const left = accountId(a), right = accountId(b);
  if (!left || !right || left === right || a.splitGroupId || b.splitGroupId ||
      a.liabilityId || b.liabilityId || a.transferRate !== b.transferRate) return false;
  if (!((a.type === "EXPENSE" && b.type === "INCOME") ||
    (b.type === "EXPENSE" && a.type === "INCOME"))) return false;
  if (typeof a.amount !== "number" || typeof b.amount !== "number" ||
      !Number.isFinite(a.amount) || !Number.isFinite(b.amount) || a.amount <= 0 || b.amount <= 0) return false;
  if (!currencies) return true;
  if (!currencies.has(left) || !currencies.has(right)) return false;
  const from = currencies.get(left), to = currencies.get(right);
  if (typeof from !== "string" || typeof to !== "string") return a.transferRate === undefined && a.amount === b.amount;
  return a.type === "EXPENSE"
    ? consistentTransfer(a.amount, b.amount, from, to, a.transferRate, b.transferRate)
    : consistentTransfer(b.amount, a.amount, to, from, b.transferRate, a.transferRate);
}

// A conflict picker operates on a single row. Never hand it a decision that
// could delete one leg of a transfer or part of a receipt independently.
function checkGroups(
  base: Map<string, Row>, mine: Map<string, Row>, theirs: Map<string, Row>,
  merged: Map<string, Row>, conflicts: RowConflict[], accounts: unknown
) {
  const groups = new Map<string, Set<string>>();
  for (const source of [base, mine, theirs]) {
    for (const [id, row] of source) {
      const group = transactionGroup(row);
      if (!group) continue;
      const ids = groups.get(group) ?? new Set<string>();
      ids.add(id);
      groups.set(group, ids);
    }
  }
  if (!groups.size) return;
  const currencies = Array.isArray(accounts)
    ? new Map<string, unknown>(accounts.map(account => [account.id, account.currency]))
    : null;
  const disputed = new Set(conflicts.filter(c => {
    if (c.collection !== "transactions") return false;
    if (!c.mine || !c.theirs) return true;
    const group = transactionGroup(c.mine);
    return group !== transactionGroup(c.theirs) ||
      (group !== null && !samePosting(c.mine, c.theirs));
  }).map(c => c.key));
  for (const [group, ids] of groups) {
    const members = [...ids].filter(id => {
      const row = merged.get(id);
      return row && transactionGroup(row) === group;
    });
    const transfer = group.startsWith("transfer:");
    const complete = members.length === ids.size && members.length >= 2 &&
      [mine, theirs].some(source => members.every(id => {
        const row = source.get(id);
        if (!row || transactionGroup(row) !== group) return false;
        // All monetary fields of a receipt or transfer must coexist on one
        // device. Checking only the total allows accidental reallocations.
        return samePosting(row, merged.get(id)!);
      }));
    const validPair = !transfer || (members.length === 2 &&
      validTransfer(merged.get(members[0])!, merged.get(members[1])!, currencies));
    if (![...ids].some(id => disputed.has(id)) && (!members.length || (complete && validPair))) continue;
    throw new MergeBlockedError(getClientLocale() === "en"
      ? "Conflicting changes to a transfer or split purchase. Both copies kept. Restore the complete operation or delete it on both devices before retrying."
      : "Устройства по-разному изменили перевод или разделённую покупку. Обе копии сохранены. Восстановите операцию целиком или удалите её на обоих устройствах и повторите синхронизацию.");
  }
}

/** Слияние одного раздела. Дописывает спорные строки в `conflicts`. */
function mergeCollection(
  collection: string,
  identify: Identity,
  base: Book | null,
  mine: Book,
  theirs: Book,
  mineMarks: Map<string, Tombstone>,
  theirsMarks: Map<string, Tombstone>,
  conflicts: RowConflict[],
  combine?: typeof combinePurchases,
  accounts?: unknown
): Row[] {
  const baseRows = indexRows(base?.[collection], identify);
  const mineRows = indexRows(mine[collection], identify);
  const theirsRows = indexRows(theirs[collection], identify);

  const merged = new Map<string, Row>();
  const keys = new Set([...baseRows.keys(), ...mineRows.keys(), ...theirsRows.keys()]);

  for (const key of keys) {
    const id = graveId(collection, key);
    const here = sideOf(mineRows.get(key), mineMarks.has(id));
    const there = sideOf(theirsRows.get(key), theirsMarks.has(id));
    const was = baseRows.get(key);

    const changedHere = touched(here, was);
    const changedThere = touched(there, was);

    // Тронуто с одной стороны — берём тронутое. Спрашивать не о чем.
    if (!changedHere) {
      if (there.kind === "present") merged.set(key, there.row);
      continue;
    }
    if (!changedThere) {
      if (here.kind === "present") merged.set(key, here.row);
      continue;
    }

    const rowHere = rowOf(here);
    const rowThere = rowOf(there);

    if (combine && rowHere && rowThere) {
      const combined = combine(was, rowHere, rowThere, mine, theirs, base);
      if (combined) {
        merged.set(key, combined);
        continue;
      }
    }

    // Тронуто с обеих — но одинаково. Это не спор.
    // Identical defaults on two fresh devices have different local creation times.
    if (collection === "profiles" && rowHere && rowThere &&
        sameRow({ ...rowHere, createdAt: undefined }, { ...rowThere, createdAt: undefined })) {
      merged.set(key, rowThere);
      continue;
    }
    if (rowHere && rowThere && sameRow(rowHere, rowThere)) {
      merged.set(key, stampOf(rowHere) >= stampOf(rowThere) ? rowHere : rowThere);
      continue;
    }

    // A rename and a posting are independent. Compare the descriptive
    // fields separately so a later name cannot reopen a closed account.
    if (collection === "accounts" && rowHere && rowThere && was) {
      const details = (row: Row) => ({ ...row, balance: undefined, isArchived: undefined, archivedOn: undefined });
      const here = details(rowHere),
        there = details(rowThere),
        before = details(was);
      if (!sameRow(here, there) && (sameRow(here, before) || sameRow(there, before))) {
        const renamed = sameRow(here, before) ? rowThere : rowHere;
        merged.set(key, renamed);
        continue;
      }
    }

    // Тронуто с обеих, и вся разница — в накопленном. Складываем приращения:
    // это не спор, а две настоящие траты, каждая из которых обязана вычесться.
    if (rowHere && rowThere && was) {
      const summed = sumDeltas(collection, was, rowHere, rowThere);

      if (summed) {
        merged.set(key, summed);
        continue;
      }
    }
    if (!rowHere && !rowThere) continue; // удалили обе стороны

    // Одна сторона удалила, вторая держит строку. Спор ли это, решает время:
    // след удаления новее последней правки строки — значит, её после удаления
    // никто не трогал, и спрашивать не о чем. Иначе правка и удаление
    // разошлись по-настоящему, и выбирать должен человек.
    const survivor = rowHere ?? rowThere;
    if (!rowHere || !rowThere) {
      const mark = (rowHere ? theirsMarks : mineMarks).get(graveId(collection, key));
      const buried = mark ? Date.parse(mark.deletedAt) : NaN;
      if (Number.isFinite(buried) && stampOf(survivor) < buried) {
        if (was) conflicts.push({ collection, key, mine: rowHere, theirs: rowThere, chosen: rowHere ? "theirs" : "mine" });
        continue;
      }
    }

    // Настоящий спор. Предварительно кладём то, что не теряет данных: при
    // «правка против удаления» — строку, иначе — правку посвежее. Чужая берёт
    // верх при равенстве: её уже видят остальные устройства, и разойтись
    // решениям нельзя, иначе книга не сойдётся никогда.
    let chosen: "mine" | "theirs";
    if (!rowThere) chosen = "mine";
    else if (!rowHere) chosen = "theirs";
    else chosen = stampOf(rowHere) > stampOf(rowThere) ? "mine" : "theirs";

    conflicts.push({ collection, key, mine: rowHere, theirs: rowThere, chosen });
    const winner = chosen === "mine" ? rowHere : rowThere;
    if (winner) merged.set(key, winner);
  }

  if (collection === "transactions") checkGroups(baseRows, mineRows, theirsRows, merged, conflicts, accounts);
  return inTheirOrder(merged, mineRows, theirsRows);
}

function mergeNested(base: Book | null, mine: Book, theirs: Book, conflicts: RowConflict[]): Book {
  const groups = new Map<string, Array<readonly [string, Identity]>>();
  for (const [parent, field, identify] of NESTED_ROWS) {
    const list = groups.get(parent) ?? [];
    list.push([field, identify]);
    groups.set(parent, list);
  }

  const result: Book = {};
  for (const [parent, fields] of groups) {
    const theirsParent = theirs[parent];
    if (!isRow(theirsParent)) continue;
    const mineParent = isRow(mine[parent]) ? (mine[parent] as Row) : {};
    const baseParent = isRow(base?.[parent]) ? (base?.[parent] as Row) : null;

    // Производное берём с сервера целиком, а свои списки сливаем.
    const next: Row = { ...theirsParent };
    for (const [field, identify] of fields) {
      if (field === "purchaseDebits" && !(field in mineParent) && !(field in theirsParent))
        continue;
      next[field] = mergeCollection(
        field,
        identify,
        baseParent,
        mineParent,
        theirsParent,
        new Map(),
        new Map(),
        field === "portfolio" ? conflicts : [],
        field === "portfolio" && baseParent ? combinePurchases : undefined
      );
    }
    result[parent] = next;
  }
  return result;
}

/**
 * Сливает свою книгу с чужой, опираясь на основу.
 *
 * Поля, не разложенные на строки, — тема, валюта, ключ к ИИ, настройки — идут
 * по правилу «кто тронул, тот и прав», а при обоюдной правке берётся чужое.
 * Именно чужое, а не своё: два устройства обязаны прийти к одному ответу, иначе
 * они будут вечно переубеждать друг друга. Цена ошибки здесь — переключатель, а
 * не деньги; строки, где лежат деньги, разбираются выше и по-другому.
 */
export function mergeBooks(base: Book | null, mine: Book, theirs: Book): MergeReport {
  // Plans and limits are bare amounts in the book's base currency. Never
  // merge their rows independently of a concurrent currency change.
  const local = mine.currency;
  const remote = theirs.currency;
  if (typeof local === "string" && typeof remote === "string" && local !== remote) {
    const pair = isSupportedCurrency(local) && isSupportedCurrency(remote)
      ? ` (${local} / ${remote})` : "";
    throw new MergeBlockedError(getClientLocale() === "en"
      ? `Different base currencies${pair}. Sync paused. Both copies are kept. Save a backup on each device. In Settings, choose the same currency, confirm the conversion rate and retry sync.`
      : `Разные валюты книг${pair}. Синхронизация приостановлена, обе версии сохранены. Сделайте копию на каждом устройстве. В настройках выберите одинаковую валюту, подтвердите курс пересчёта и повторите синхронизацию.`);
  }
  const conflicts: RowConflict[] = [];
  if (!base) checkUnbasedSales(mine, theirs);
  const inputs = checkMoneyMerge(base, mine, theirs);
  const mineMarks = tombstones(mine);
  const theirsMarks = tombstones(theirs);

  const state: Book = { ...theirs };

  for (const [collection, identify] of STAMPED) {
    // Раздела нет ни в одной из трёх книг — значит, его и не должно появиться.
    // Заведи мы пустой список на ровном месте, слитое перестало бы совпадать с
    // чужим, `differs` сказал бы «есть что отправить», и два устройства начали
    // бы гонять пустоту друг другу.
    if (!(collection in mine) && !(collection in theirs) && !(base && collection in base)) continue;
    state[collection] = mergeCollection(
      collection,
      identify,
      base,
      mine,
      theirs,
      mineMarks,
      theirsMarks,
      conflicts,
      undefined,
      state.accounts
    );
  }

  // Account reconciliation also needs the merged cash movements in the portfolio.
  if (Array.isArray(mine.profiles) && Array.isArray(theirs.profiles)) {
    state.profiles = mergeCollection("profiles", row => typeof row.id === "string" ? row.id : null,
      base, mine, theirs, mineMarks, theirsMarks, conflicts);
  }
  if (base && Array.isArray(base.sheets) && Array.isArray(state.sheets)) {
    const present = new Set(state.sheets.map(row => row.id));
    const removed = new Set(base.sheets.filter(row => !present.has(row.id)).map(row => row.id));
    for (const name of ["freeCells","sheetCells","sheetColumns","sheetMonths","sheetTargets"]) {
      const cells = state[name];
      if (Array.isArray(cells) && cells.some(cell => removed.has(cell.sheetId))) {
        throw new MergeBlockedError(getClientLocale() === "en"
          ? "Sheet deleted on one device and edited on another. Both copies kept. Restore the sheet or save both copies before retrying."
          : "На одном устройстве лист удалён, на другом изменён. Обе копии сохранены. Верните лист или сохраните обе копии перед повтором.");
      }
    }
  }

  Object.assign(state, mergeNested(base, mine, theirs, conflicts));
  if (base) {
    const replayed = reconcileSales(base, mine, theirs, state);
    for (let i = conflicts.length - 1; i >= 0; i--) {
      const row = conflicts[i];
      if (row.collection === "portfolio" && replayed.has(row.key)) conflicts.splice(i, 1);
    }
  }
  reconcileBalances(base ?? {}, mine, theirs, state, inputs);

  for (const field of UNIONS) {
    if (!(field in mine) && !(field in theirs)) continue;
    const here = Array.isArray(mine[field]) ? (mine[field] as unknown[]) : [];
    const there = Array.isArray(theirs[field]) ? (theirs[field] as unknown[]) : [];
    const previous = new Set(Array.isArray(base?.[field]) ? base[field] as unknown[] : []);
    const localSet = new Set(here);
    const remoteSet = new Set(there);
    const used = new Set([state.plans, state.planNotes].flatMap(rows => Array.isArray(rows) ? rows.map(row => row.month) : []));
    state[field] = [...new Set([...there, ...here])].filter(month =>
      !previous.has(month) || used.has(month) || (localSet.has(month) && remoteSet.has(month))
    ).sort();
  }

  // Следы удалений объединяются: след, до которого одно устройство ещё не
  // дошло, обязан до него доехать, иначе удалённое воскреснет на следующем круге.
  const marks = new Map(theirsMarks);
  for (const [key, mark] of mineMarks) {
    const other = marks.get(key);
    if (!other || Date.parse(mark.deletedAt) > Date.parse(other.deletedAt)) marks.set(key, mark);
  }
  // A complete-section book can supply the format marker during an upgrade
  // even when an older peer omitted the empty tombstone array.
  if (marks.size > 0 || DELETIONS_FIELD in theirs || mine.localSectionsVersion === 1)
    state[DELETIONS_FIELD] = [...marks.values()];

  // Остальные поля: тронувший прав, при обоюдной правке — чужое (оно уже
  // сверху). Поэтому здесь достаточно перенести своё там, где чужое совпало с
  // основой.
  if (base) {
    const handled = new Set<string>([
      ...STAMPED.map(([collection]) => collection),
      ...NESTED_ROWS.map(([parent]) => parent),
      ...UNIONS,
      "profiles",
      DELETIONS_FIELD
    ]);
    for (const field of Object.keys(mine)) {
      if (handled.has(field)) continue;
      if (!sameValue(theirs[field], base[field])) continue;
      if (sameValue(mine[field], base[field])) continue;
      state[field] = mine[field];
    }
  }

  // Какой профиль открыт — дело этого устройства, а не общих данных. Список
  // профилей ездит одной книгой, и при слиянии открытый профиль брался с
  // того устройства, чья правка свежее: подключил ноутбук — и он молча
  // переключался на профиль телефона, а только что объединённые записи
  // «пропадали» в другом профиле. Своё остаётся своим, если такой профиль в
  // слитом списке есть. И в «есть ли что отправить» эта разница не входит:
  // иначе два устройства с разными открытыми профилями перекидывали бы
  // список друг другу без конца.
  let compared = state;
  for (const field of DEVICE_FIELDS) {
    const own = mine[field];
    const profiles = Array.isArray(state.profiles)
      ? (state.profiles as Array<{ id?: unknown }>)
      : [];
    if (typeof own !== "string" || !profiles.some((profile) => profile.id === own)) continue;
    state[field] = own;
    compared = { ...compared, [field]: theirs[field] };
  }

  return { state, conflicts, differs: !sameValue(compared, theirs) };
}

/** Поля книги, которые у каждого устройства свои (см. конец mergeBooks). */
const DEVICE_FIELDS = ["activeProfileId"] as const;
