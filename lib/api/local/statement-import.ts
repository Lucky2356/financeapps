import { id, toFormObject } from "@/lib/api/local/helpers";
import { storedTransactionDate } from "@/lib/transactions/date";
import { isUsableMoney, roundMoney } from "@/lib/utils";
import { apiCount, apiText } from "@/lib/i18n/api-text";
import {
  isTransferCategoryLabel,
  TRANSFER_CATEGORY_KEY,
  transferKeyOf
} from "@/lib/transactions/transfers";
import { parseImportedAmount, parseImportedDate } from "@/services/import/CsvParsing";
import { createCategorySuggester, type CategorySuggester } from "@/lib/category-suggest";
import { findTransferPairs } from "@/lib/transactions/transfer-pairs";
import { matchRule } from "@/lib/categorization-rules";
import type { TransactionRow } from "@/types/finance";
import { type LocalState, DEFAULT_IMPORT_ACCOUNT_KEY } from "@/lib/api/local/state";
import {
  saleIds,
  archivedAccountNamed,
  findOrCreateAccount,
  findOrCreateAppAccount,
  findOrCreateAppCategory,
  findOrCreateCategory
} from "@/lib/api/local/money";

import { attachTransfers, upsertTransaction, reverseTransaction } from "@/lib/api/local/ledger";

export function importCsvRows(state: LocalState, body: unknown) {
  const input = toFormObject(body);
  const rows = JSON.parse(input.rows || "[]") as Array<Record<string, unknown>>;
  // A fresh profile has no accounts, and the import used to stop there — with
  // an English sentence, on a screen that had already read the file and shown
  // which account every row belongs to. The names in the file are enough to
  // make the accounts, the same way the categories in it are made.
  let fallbackAccount = state.accounts.find((account) => !account.isArchived);

  let imported = 0;
  let skipped = 0;
  const transactionIds: string[] = [];
  // Повтор — это строка, которая уже была в учёте ДО этого импорта, и ровно
  // столько раз, сколько она там была. Сличать с учётом, в который файл уже
  // пишется, значило бы отбросить второй кофе за 200 ₽ того же дня: две
  // одинаковые покупки в выписке — обычное дело.
  const keyOf = (parts: Array<string | number>) => parts.join("|");
  const before = new Map<string, number>();
  for (const transaction of state.transactions) {
    const key = keyOf([
      transaction.account.id,
      transaction.type,
      roundMoney(transaction.amount),
      transaction.date.slice(0, 10),
      transaction.description ?? ""
    ]);
    before.set(key, (before.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  // Столбец валюты: выбранный, а нет — узнанный по имени. Своя выгрузка пишет
  // «currency» в каждой строке; по нему новый счёт заводится в своей валюте.
  const currencyColumn =
    input.currencyColumn ||
    Object.keys(rows[0] ?? {}).find((name) => /^(currency|валюта)$/i.test(name.trim())) ||
    "";
  // Подбор категории по истории — по указателю, разобранному один раз, а не
  // разбором всей истории заново на каждую строку (lib/category-suggest).
  // Строки этого же файла в нём учитываются, как и прежде: каждая записанная
  // добавляется в его начало — туда же, где она встаёт в списке операций.
  //
  // И список операций не копируется целиком на каждую строку: на время
  // импорта новые строки собираются отдельно, а встают поверх прежних один
  // раз, в конце — в том же порядке (последняя строка файла сверху). Внутри
  // цикла прежний список никто не читает: повторы сличаются с `before`,
  // подсказка — с указателем. `finally` возвращает список и при ошибке —
  // с теми строками, что успели записаться, как было и раньше.
  const existing = state.transactions;
  const added: TransactionRow[] = [];
  let suggester: CategorySuggester | undefined;
  const suggesterNow = () => {
    if (!suggester) {
      suggester = createCategorySuggester(existing);
      for (const row of added) suggester.prepend(row);
    }
    return suggester;
  };
  try {
    for (const [index, row] of rows.entries()) {
      // Match the exact cents that will be posted, including on repeat imports.
      const rawAmount = roundMoney(parseImportedAmount(row[input.amountColumn]) ?? 0);
      const date = parseImportedDate(row[input.dateColumn]);
      if (rawAmount === 0 || !date) {
        skipped += 1;
        continue;
      }
      // Сумма вне разумного («5 000 000 000 000» — опечатка или склеенные
      // столбцы) — пропуск этой строки, как и нечитаемой. Раньше её отвергал
      // upsertTransaction посреди цикла, и одна такая строка отменяла весь файл.
      if (!isUsableMoney(Math.abs(rawAmount))) {
        skipped += 1;
        continue;
      }
      const type = rawAmount >= 0 ? "INCOME" : "EXPENSE";
      const accountName = String(row[input.accountColumn ?? ""] ?? "").trim();
      const description = String(row[input.descriptionColumn ?? ""] ?? "").trim();
      // День строки файла — тот, что будет записан, а не UTC-день местной
      // полуночи: к востоку от Гринвича это вчера, и повторный импорт того же
      // файла не узнавал ни одной строки и задваивал всё.
      const day = storedTransactionDate(date).slice(0, 10);
      // Счёт с этим именем в архиве (а открытого нет): строки, что на нём уже
      // есть, — повторы. Иначе выписка убранной в архив карты, загруженная
      // снова, ложилась целиком на новый счёт с тем же именем. Новые строки
      // идут, как и прежде, на новый открытый счёт: в архивный не пишут.
      const archived = accountName ? archivedAccountNamed(state, accountName) : undefined;
      const currency = String(row[currencyColumn] ?? "")
        .trim()
        .toUpperCase();
      if (archived && (!currency || currency === archived.currency)) {
        const archivedKey = keyOf([archived.id, type, Math.abs(rawAmount), day, description]);
        const count = seen.get(archivedKey) ?? 0;
        seen.set(archivedKey, count + 1);
        if (count < (before.get(archivedKey) ?? 0)) {
          skipped += 1;
          continue;
        }
      }
      const account = accountName
        ? findOrCreateAccount(state, accountName, [], currency)
        : (fallbackAccount ?? findOrCreateAppAccount(state, DEFAULT_IMPORT_ACCOUNT_KEY));
      if (currency && currency !== account.currency) {
        throw new Error(
          apiText("api.import.currency", { row: index + 2, currency, target: account.currency })
        );
      }
      // Rows without an account of their own follow the first one there is —
      // including one this import has just made.
      fallbackAccount = fallbackAccount ?? account;
      // Категория в ключ повтора не входит: она зависит от правил на момент
      // импорта, и повторно загруженная выписка, разнесённая уже по новому
      // правилу, задвоилась бы целиком.
      const key = keyOf([account.id, type, Math.abs(rawAmount), day, description]);
      const already = before.get(key) ?? 0;
      const count = seen.get(key) ?? 0;
      seen.set(key, count + 1);
      if (count < already) {
        skipped += 1;
        continue;
      }
      const rawCategoryName = String(row[input.categoryColumn ?? ""] ?? "").trim();
      // When the CSV row carries no category, try to auto-categorize it from
      // the description against existing transactions before falling back to a
      // generic import bucket.
      //
      // Правило человека важнее категории банка: колонку категории заполняют
      // все выписки, и правило «Пятёрочка → Продукты» при импорте не работало
      // ни разу — строка шла в «Супермаркеты» банка, заведённые заново.
      const ruledId = rawCategoryName ? matchRule(description, state.rules) : null;
      const ruled = ruledId
        ? state.categories.find((item) => item.id === ruledId && item.kind === type)
        : undefined;
      let category;
      if (ruled) {
        category = ruled;
      } else if (rawCategoryName) {
        category = findOrCreateCategory(state, rawCategoryName, type);
      } else {
        const suggestedId = suggesterNow().suggest(description, {
          type,
          rules: [...state.rules]
        });
        category =
          (suggestedId
            ? state.categories.find((item) => item.id === suggestedId && item.kind === type)
            : undefined) ??
          findOrCreateAppCategory(
            state,
            type === "INCOME" ? "data.cat.importIncome" : "data.cat.importExpense",
            type
          );
      }
      // Пустой список — чтобы upsertTransaction не копировал всю историю ради
      // одной новой строки (см. выше; на место всё встаёт в `finally`).
      state.transactions = [];
      const created = upsertTransaction(
        state,
        {
          amount: String(Math.abs(rawAmount)),
          type,
          accountId: account.id,
          categoryId: category.id,
          date: date.toISOString(),
          description
        },
        "POST"
      );
      created.origin = "statement";
      added.push(created);
      suggester?.prepend(created);
      transactionIds.push(created.id);
      imported += 1;
    }
  } finally {
    state.transactions = [...added.reverse(), ...existing];
  }
  if (transactionIds.length > 0) {
    state.importBatches = [
      { id: id("import"), importedAt: new Date().toISOString(), transactionIds },
      ...(state.importBatches ?? []).slice(0, 9)
    ];
  }
  const linkedTransfers = linkImportedTransfers(state, new Set(transactionIds));
  return { imported, skipped, linkedTransfers };
}

/** Перевод по словам банка: категория «Переводы» или «между своими счетами». */
const OWN_TRANSFER_TEXT = /между\s+(своими\s+)?сч[её]тами|сво(й|им|ими)\s+сч[её]т|own\s+accounts?/i;

function looksLikeTransfer(row: TransactionRow): boolean {
  return (
    isTransferCategoryLabel(row.category.label) || OWN_TRANSFER_TEXT.test(row.description ?? "")
  );
}

/**
 * Перевод между своими счетами, пришедший выписками, — две строки: списание с
 * одной карты и поступление на другую. Связанными в перевод они не приходят, и
 * итоги считали их доходом и тратой: план/факт показывал «Переводы» в расходах
 * и доходах, а в «В сбережения» — ноль, хотя деньги ушли на вклад. Пока
 * проверка повторов ошибочно выбрасывала вторую половину (до 2.8.3), это было
 * незаметно; теперь приходят обе.
 *
 * Связываются только уверенные пары: та же сумма и валюта, разные свои счета,
 * не дальше суток друг от друга (findTransferPairs, как в «Это перевод?»), хотя
 * бы одна строка — из этой загрузки, и ОБЕ банк сам назвал переводом.
 * Остальные похожие пары предлагает карточка «Это перевод?» — решает человек.
 */
function linkImportedTransfers(state: LocalState, fresh: ReadonlySet<string>): number {
  if (fresh.size === 0) return 0;
  const currencyOf = new Map(state.accounts.map((account) => [account.id, account.currency]));
  const sales = saleIds(state);
  const pairs = findTransferPairs(
    state.transactions.filter((row) => !sales.has(row.id) && looksLikeTransfer(row)),
    (accountId) => currencyOf.get(accountId) ?? state.currency
  ).filter((pair) => fresh.has(pair.expense.id) || fresh.has(pair.income.id));
  if (!pairs.length) return 0;
  const active = new Set(state.accounts.filter((a) => !a.isArchived).map((a) => a.id));
  const rows = new Map(state.transactions.map((row) => [row.id, row]));
  const valid = pairs.flatMap((pair) => {
    const expense = rows.get(pair.expense.id);
    const income = rows.get(pair.income.id);
    if (!expense || !income || !active.has(expense.account.id) || !active.has(income.account.id))
      return [];
    return [{ expense, income, transferId: id("transfer") }];
  });
  if (!valid.length) return 0;
  const out = findOrCreateAppCategory(state, TRANSFER_CATEGORY_KEY, "EXPENSE");
  const into = findOrCreateAppCategory(state, TRANSFER_CATEGORY_KEY, "INCOME");
  attachTransfers(state, valid, out, into);
  return valid.length;
}

export function undoLastImport(state: LocalState) {
  const [batch, ...rest] = state.importBatches ?? [];
  if (!batch) return { removed: 0 };
  // Строку импорта могли связать в перевод с операцией, записанной руками
  // («Это перевод»). Удалить одну её половину значило бы оставить вторую с
  // номером перевода и категорией «Переводы» — итоги её не считают, и деньги
  // молча выпадали бы из расходов. Разъединять вторую половину самим —
  // значит менять чужую, ручную запись и гадать, какая категория у неё была.
  // Поэтому отказ с объяснением, и импорт остаётся целым: человек удалит
  // такой перевод сам (или оставит импорт). Перевод, обе половины которого
  // из этого же импорта, уходит целиком и отмене не мешает.
  const inBatch = new Set(batch.transactionIds);
  const transferKeys = new Set(
    state.transactions
      .filter((item) => inBatch.has(item.id))
      .map((item) => transferKeyOf(item))
      .filter((key): key is string => Boolean(key))
  );
  const linked = state.transactions.filter((item) => {
    const key = transferKeyOf(item);
    return key !== null && !inBatch.has(item.id) && transferKeys.has(key);
  }).length;
  if (linked > 0)
    throw new Error(apiText("api.import.undoTransfer", { n: linked, count: apiCount(linked) }));
  // Сохраняем порядок округления, но обходим всю книгу только один раз.
  const byId = new Map(state.transactions.map((row) => [row.id, row]));
  let removed = 0;
  for (const transactionId of inBatch) {
    const row = byId.get(transactionId);
    if (!row) continue;
    reverseTransaction(state, row);
    removed += 1;
  }
  state.transactions = state.transactions.filter((row) => !inBatch.has(row.id));
  state.importBatches = rest;
  return { removed, importBatchId: batch.id };
}
