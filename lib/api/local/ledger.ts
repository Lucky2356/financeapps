// Учёт: счета, операции, переводы, разбивка чека, сверка остатка и импорт
// выписки. Чтение страниц «Счета» и «Учёт» вынесено в ledger-views.ts.

import { checkEdit } from "./edit-guard";
import { id, monthKeyOf, toFormObject } from "@/lib/api/local/helpers";
import { tripTagFor } from "@/lib/api/local/extras";
import { transactionRowSchema } from "@/lib/api/local/schemas";
import { storedTransactionDate } from "@/lib/transactions/date";
import { exchange, parseRate, quote } from "@/lib/transactions/fx";
import { convert, isSupportedCurrency } from "@/lib/currency";
import { isUsableMoney, MAX_MONEY, roundMoney } from "@/lib/utils";
import { apiText, moneyRangeText } from "@/lib/i18n/api-text";
import {
  displayDescription,
  isTransfer,
  TRANSFER_CATEGORY_KEY,
  transferKeyOf
} from "@/lib/transactions/transfers";
import { dataText } from "@/lib/i18n/data-text";
import { isoDay } from "@/lib/net-worth-snapshots";
import type { AccountRow, TransactionRow } from "@/types/finance";
import { type LocalState, withCurrentNames, RECONCILE_CATEGORY_KEY, familyFields } from "@/lib/api/local/state";
import { applyBalance, saleIds, findOrCreateAppCategory, ratesOf } from "@/lib/api/local/money";

/**
 * Остаток из формы счёта: «1 000,50» с пробелами и запятой, пусто — ноль,
 * минус допустим (кредитка). Не число — понятный отказ: NaN доходил до проверки
 * книги, и человек видел «значение не подходит — поле accounts.0.balance».
 */
function accountBalance(raw: string | undefined): number {
  const value = Number(
    String(raw ?? "")
      .replace(/[\s\u00a0]/g, "")
      .replace(",", ".") || 0
  );
  if (!Number.isFinite(value)) throw new Error(apiText("api.account.balanceNumber"));
  // «1e308» — тоже число, но сумма таких остатков даёт бесконечный капитал, и
  // после него не сохранялась ни одна запись. Предел тот же, что у операций.
  if (Math.abs(value) > MAX_MONEY)
    throw new Error(apiText("api.account.balanceRange", { max: MAX_MONEY / 1e9 }));
  return roundMoney(value);
}

export function upsertAccount(state: LocalState, body: unknown, method: "POST" | "PUT") {
  const input = toFormObject(body);
  const requestedCurrency = String(input.currency ?? "").toUpperCase();
  // What is already stored and not in the form stays: the archive flag lives
  // only on the record, and rebuilding the account from the fields shown
  // quietly brought an archived account back.
  const previous =
    method === "PUT" && input.id ? state.accounts.find((item) => item.id === input.id) : undefined;
  if (method === "PUT") checkEdit(previous, input, previous?.balance);
  // Даже у пустого сейчас счёта могут остаться операции в корзине.
  if (previous && requestedCurrency && requestedCurrency !== previous.currency)
    throw new Error(apiText("api.account.fixedCurrency"));
  const balance = previous && input.balance === undefined ? previous.balance : accountBalance(input.balance);
  if (previous?.isArchived && balance !== previous.balance)
    throw new Error(apiText("api.account.archived"));
  const account = {
    ...previous,
    id: method === "PUT" && input.id ? input.id : id("account"),
    // Длиннее 100 знаков схема книги не примет — счёт с остатком пропал бы
    // при следующем запуске. Обрезаем.
    name: (input.name?.trim() || previous?.name || dataText("data.account.new")).slice(0, 100),
    type: input.type || previous?.type || "DEBIT_CARD",
    balance,
    // Honour an explicitly chosen supported currency; fall back to the base.
    currency: isSupportedCurrency(requestedCurrency) ? requestedCurrency : previous?.currency ?? state.currency,
    // Savings terms. A blank rate means "no interest", so the fields are
    // dropped rather than stored as zero.
    ...(() => {
      if (previous && input.interestRate === undefined) return {};
      const rate = Number(input.interestRate);
      // Clearing the rate has to clear the terms too, now that the stored
      // record is the starting point.
      if (!Number.isFinite(rate) || rate <= 0)
        return { interestRate: undefined, interestCompounding: undefined };
      const period = input.interestCompounding;
      const compounding: AccountRow["interestCompounding"] =
        period === "QUARTERLY" || period === "YEARLY" ? period : "MONTHLY";
      // Больше 1000 % схема не примет; такую ставку вводят только по ошибке.
      return { interestRate: Math.min(rate, 1000), interestCompounding: compounding };
    })(),
    // Срок вклада — только у сберегательного счёта; пусто — накопительный.
    depositEndsOn:
      previous && input.type === undefined && input.depositEndsOn === undefined
        ? previous.depositEndsOn
        : (input.type || previous?.type || "DEBIT_CARD") === "SAVINGS" &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(input.depositEndsOn ?? ""))
        ? String(input.depositEndsOn)
        : undefined
  };

  state.accounts =
    method === "PUT"
      ? state.accounts.map((item) => (item.id === account.id ? account : item))
      : [...state.accounts, account];
  state.transactions = state.transactions.map((transaction) =>
    transaction.account.id === account.id
      ? { ...transaction, account: { id: account.id, label: account.name } }
      : transaction
  );
  state.recurringTransactions = state.recurringTransactions.map((item) =>
    item.account.id === account.id ? withCurrentNames(state, item) : item
  );
  return account;
}

export function upsertTransaction(
  state: LocalState,
  body: unknown,
  method: "POST" | "PUT",
  recurringId?: string
) {
  const input = toFormObject(body);
  const previous =
    method === "PUT" && input.id
      ? state.transactions.find((item) => item.id === input.id)
      : undefined;
  if (method === "PUT") checkEdit(previous, input);
  // Правка половины перевода проверяется до всего остального — отказ должен
  // объяснять, что не так с переводом, а не просить выбрать счёт.
  if (previous) checkTransferEdit(state, previous, input);
  const account = state.accounts.find((item) => item.id === input.accountId && !item.isArchived);
  const category = state.categories.find((item) => item.id === input.categoryId);
  if (!account || !category) throw new Error(apiText("api.ledger.pickAccountCategory"));

  if (input.expectedCurrency && input.expectedCurrency !== account.currency)
    throw new Error(apiText("api.ledger.currencyChanged"));

  if (method === "PUT" && input.id) deleteTransaction(state, input.id);

  const raw = roundMoney(Number(input.amount));
  const foreign = input.entryCurrency && input.entryCurrency !== account.currency;
  if (foreign && (!isSupportedCurrency(input.entryCurrency) || !isUsableMoney(raw) ||
    input.transferId || (previous && isTransfer(previous)))) throw new Error(moneyRangeText());
  const rate = parseRate(input.fxRate ?? "");
  const amount = foreign ? exchange(raw, input.entryCurrency, account.currency, rate) : raw;
  const original = foreign ? { amount: raw, currency: input.entryCurrency, rate }
    : previous?.amount === amount && previous.account.id === account.id ? previous.original : undefined;
  // Checked here because the stored schema demands a positive number: a zero
  // or a stray letter used to be written happily and made the whole document
  // unreadable on the next start.
  if (!isUsableMoney(amount)) throw new Error(moneyRangeText());
  const type = input.type === "INCOME" ? "INCOME" : "EXPENSE";
  if (input.fromFavorite === "1" && type === "EXPENSE" && state.liabilities.some(d =>
    d.paymentCategoryId === category.id && d.balance > 0 && !d.settledAt))
    throw new Error(apiText("api.inv.favoriteDebt"));
  const linkedRecurringId = recurringId ?? previous?.recurringId;
  // Только явный выбор формы. Автоплатежи и /debts/pay сами пересчитывают долг.
  const selected = input.paymentLink === "none" ? "" : input.paymentLink;
  const linkedLiabilityId = type !== "EXPENSE" ? undefined
    : selected !== undefined ? (selected || undefined)
    : input.liabilityId || previous?.liabilityId;
  if (selected && linkedLiabilityId && selected !== previous?.liabilityId) {
    const target = state.liabilities.find((item) => item.id === selected);
    if (!target || target.settledAt || target.balance <= 0 ||
        target.paymentCategoryId !== category.id || category.kind !== "EXPENSE" ||
        previous?.splitGroupId || input.splitGroupId || input.transferId ||
        (previous && isTransfer(previous))) {
      throw new Error(apiText("api.debt.link"));
    }
  }
  // Метка длиннее 40 знаков записывалась, а схема книги её не принимает: при
  // следующем запуске пропадала вся операция, а остаток счёта — с ней.
  //
  // Правка без поля `tags` (массовая смена категории, правила, ИИ) метки не
  // трогает — берутся прежние, как фото и номер перевода. Пустая строка —
  // это «снять все метки», её форма правки и присылает.
  const tags =
    method === "PUT" && input.tags === undefined
      ? [...(previous?.tags ?? [])]
      : String(input.tags ?? "")
          .split(",")
          .map((value) => value.trim().slice(0, 40).trim())
          .filter(Boolean)
          .slice(0, 12);
  // Идёт поездка — новая трата получает её метку сама (lib/trips). Плановые
  // платежи (аренда, подписки), платёж по долгу и перевод между своими
  // счетами — не поездка: ипотека, внесённая из отпуска, в его бюджет не
  // входит. «Не отмечать» тоже уважается.
  if (
    method === "POST" &&
    !recurringId &&
    !linkedLiabilityId &&
    !input.transferId &&
    input.noTrip !== "1" &&
    type === "EXPENSE"
  ) {
    const tripTag = tripTagFor(state, storedTransactionDate(input.date).slice(0, 10));
    if (tripTag && !tags.includes(tripTag)) tags.push(tripTag);
  }
  const date = storedTransactionDate(input.date);
  // One occurrence has the same identity on every device. A retry must not
  // replace a user edit or debit the account a second time.
  const occurrence = recurringId ? "tx-plan-" + recurringId + "-" + date.slice(0, 10) : undefined;
  if (occurrence) {
    const posted = state.transactions.find(row => row.id === occurrence ||
      (row.recurringId === recurringId && row.date === date && !row.id.startsWith("tx-plan-")));
    if (posted) return posted;
  }
  const transferId = previous ? transferKeyOf(previous) : input.transferId;
  const transaction: TransactionRow & { recurringId?: string } = {
    id: method === "PUT" && input.id ? input.id : occurrence ?? id("tx"),
    amount,
    ...(original ? { original } : {}),
    ...(previous?.origin ? { origin: previous.origin } : {}),
    ...(previous?.transferRate ? { transferRate: previous.transferRate } : {}),
    type,
    // The calendar day, always stored the same way — see storedTransactionDate.
    date,
    // Вставленная из старой выписки пометка не должна присоединять трату
    // к чужому переводу и скрывать её из итогов.
    description: (transferId ? input.description?.trim() : displayDescription(input.description)) || null,
    account: { id: account.id, label: account.name },
    category: {
      id: category.id,
      label: category.label,
      color: category.color,
      ...(category.icon ? { icon: category.icon } : {})
    },
    ...(linkedRecurringId ? { recurringId: linkedRecurringId } : {}),
    ...(linkedLiabilityId ? { liabilityId: linkedLiabilityId } : {}),
    ...(previous?.autoPaid && linkedLiabilityId && linkedLiabilityId === previous.liabilityId ? { autoPaid: true } : {}),
    ...(previous?.debtApplied !== undefined &&
    previous.liabilityId === linkedLiabilityId &&
    previous.account.id === account.id &&
    previous.amount === amount &&
    // The card debit may stay unchanged when both the quoted rate and
    // the amount paid in the debt currency are corrected.
    previous.original?.currency === original?.currency &&
    previous.original?.amount === original?.amount &&
    previous.type === type
      ? { debtApplied: previous.debtApplied, debtPaymentAmount: previous.debtPaymentAmount }
      : {}),
    ...(tags.length ? { tags } : {}),
    // Правка одной части разделённой покупки оставляет её частью покупки:
    // форма правки группу не присылает, и без этого часть отрывалась —
    // пропадал значок «разбивка», а удаление покупки её не задевало.
    ...(input.splitGroupId || previous?.splitGroupId
      ? { splitGroupId: String(input.splitGroupId || previous?.splitGroupId) }
      : {}),
    // То же для перевода: форма правки его номер не присылает, и половина
    // перевода после правки даты становилась обычным доходом или тратой.
    ...(transferId ? { transferId } : {}),
    // Семья: кто платил и общая ли трата. Форма, которая этих полей не знает
    // (быстрая смена категории, правило), их не теряет — берутся прежние.
    ...familyFields(state, input, previous),
    // Фото чека живёт отдельно (lib/photos) — правка операции его не теряет.
    ...(previous?.photo ? { photo: previous.photo } : {}),
    // Когда операцию записали. Операций одного дня бывает много, и порядок
    // между ними держался только на месте строки в массиве — а синхронизация
    // кладёт пришедшую строку туда, где она оказалась при слиянии. Только
    // что добавленная на телефоне операция вставала на ПК третьей.
    // Правка момента записи не меняет.
    ...(previous?.createdAt
      ? { createdAt: previous.createdAt }
      : method === "POST"
        ? { createdAt: occurrence ? date : new Date().toISOString() }
        : {})
  };

  state.transactions = [
    transaction,
    ...state.transactions.filter((item) => item.id !== transaction.id)
  ];
  applyBalance(state, account.id, type === "INCOME" ? amount : -amount);
  if (linkedLiabilityId && (method === "PUT" || selected)) {
    applyDebtPayment(state, transaction, -1);
  }
  if (method === "PUT" && previous) keepTransferInStep(state, previous, transaction);
  return transaction;
}

/** Счёт убран в архив. Счёта, которого нет вовсе, это не касается. */
export function isArchivedAccount(state: LocalState, accountId: string): boolean {
  return state.accounts.some((item) => item.id === accountId && item.isArchived);
}

/**
 * Что нельзя сделать с половиной перевода правкой.
 *
 * — Сменить тип. Номер перевода строка сохраняет (см. upsertTransaction), и
 *   поступление, ставшее тратой, оставалось «переводом»: итоги его не видят,
 *   а капитал сдвигался на двойную сумму из ниоткуда.
 * — Поставить её на счёт второй половины: перевод со счёта на него же.
 * — Править перевод, вторая половина которого на счёте в архиве: сумма второй
 *   половины поменялась бы на архивном счёте, а он в капитал не входит.
 */
function checkTransferEdit(
  state: LocalState,
  previous: TransactionRow,
  input: ReturnType<typeof toFormObject>
) {
  const key = transferKeyOf(previous);
  if (!key) return;
  const halves = state.transactions.filter((row) => transferKeyOf(row) === key);
  if (halves.some((row) => isArchivedAccount(state, row.account.id)))
    throw new Error(apiText("api.transfer.archived"));
  const type = input.type === "INCOME" ? "INCOME" : "EXPENSE";
  if (type !== previous.type) throw new Error(apiText("api.transfer.typeLocked"));
  const partner = halves.find((row) => row.id !== previous.id);
  if (partner && partner.account.id === input.accountId)
    throw new Error(apiText("api.transfer.sameAccount"));
  const from = state.accounts.find((account) => account.id === previous.account.id);
  const to = state.accounts.find((account) => account.id === input.accountId);
  if (from && to && from.currency !== to.currency)
    throw new Error(apiText("api.transfer.currencyLocked"));
}

/**
 * Правка одной половины перевода двигает и вторую.
 *
 * Форма правки открывается на любой строке, в том числе на половине перевода.
 * Раньше переписывалась только она: списание 1 000 → 1 500, а поступление
 * оставалось 1 000. Пятьсот рублей исчезали из капитала и не попадали ни в
 * одну трату — перевод в итоги не входит. Теперь вторая половина получает ту
 * же сумму (между валютами — по тому же курсу, что был у пары) и ту же дату.
 */
export function keepTransferInStep(state: LocalState, previous: TransactionRow, edited: TransactionRow) {
  const key = transferKeyOf(previous);
  if (!key) return;
  const partner = state.transactions.find(
    (row) => row.id !== edited.id && transferKeyOf(row) === key
  );
  if (!partner) return;
  const editedAccount = state.accounts.find((item) => item.id === edited.account.id);
  const partnerAccount = state.accounts.find((item) => item.id === partner.account.id);
  const sameCurrency = editedAccount?.currency === partnerAccount?.currency;
  const amount =
    edited.amount === previous.amount
      ? partner.amount
      : sameCurrency
        ? edited.amount
        : previous.transferRate && editedAccount && partnerAccount
          ? exchange(edited.amount, editedAccount.currency, partnerAccount.currency,
              editedAccount.currency === "RUB" || partnerAccount.currency === "RUB" || edited.type === "EXPENSE"
                ? previous.transferRate : 1 / previous.transferRate)
          : roundMoney((partner.amount * edited.amount) / previous.amount);
  if (!isUsableMoney(amount)) throw new Error(moneyRangeText());
  if (amount === partner.amount && edited.date === partner.date) return;
  const delta = amount - partner.amount;
  if (delta !== 0)
    applyBalance(state, partner.account.id, partner.type === "INCOME" ? delta : -delta);
  state.transactions = state.transactions.map((row) =>
    row.id === partner.id
      ? { ...row, amount, date: edited.date, ...(delta !== 0 ? { original: undefined } : {}) }
      : row
  );
}

/**
 * Одна покупка — несколько категорий: «Пятёрочка 2 340 ₽» — это продукты 1 900
 * и бытовая химия 440. Записывается как несколько операций с общим
 * `splitGroupId`: итоги по категориям считают каждую часть там, где она есть,
 * а список показывает их как одну покупку. Все части пишутся разом — или ни
 * одной: половина чека хуже, чем никакого.
 */
export function createSplit(state: LocalState, body: unknown): TransactionRow[] {
  const input = toFormObject(body);
  let parts: Array<{ categoryId?: unknown; amount?: unknown }>;
  try {
    parts = JSON.parse(String(input.parts ?? "[]"));
  } catch {
    parts = [];
  }
  if (!Array.isArray(parts) || parts.length < 2) throw new Error(apiText("api.split.minParts"));
  const cleaned = parts.map((part) => ({
    categoryId: String(part?.categoryId ?? ""),
    amount: roundMoney(Number(String(part?.amount ?? "").replace(",", ".")))
  }));
  if (cleaned.some((part) => !part.categoryId || !(part.amount > 0)))
    throw new Error(apiText("api.split.partInvalid"));

  // Проверить всё до первой записи: upsertTransaction меняет состояние сразу,
  // и отказ на третьей части оставил бы две первые в памяти.
  if (!state.accounts.some((item) => item.id === input.accountId && !item.isArchived))
    throw new Error(apiText("api.ledger.pickAccountCategory"));
  if (cleaned.some((part) => !state.categories.some((item) => item.id === part.categoryId)))
    throw new Error(apiText("api.ledger.pickAccountCategory"));
  if (cleaned.some((part) => !isUsableMoney(part.amount))) throw new Error(moneyRangeText());

  const account = state.accounts.find(item => item.id === input.accountId)!;
  const foreign = input.entryCurrency && input.entryCurrency !== account.currency;
  if (foreign && !isSupportedCurrency(input.entryCurrency)) throw new Error(moneyRangeText());
  const rate = parseRate(input.fxRate ?? "");
  // Round the running total so that all parts add up to the preview.
  let running = 0;
  let converted = 0;
  const booked = cleaned.map(part => {
    if (!foreign) return part.amount;
    running = roundMoney(running + part.amount);
    const next = exchange(running, input.entryCurrency, account.currency, rate);
    const delta = roundMoney(next - converted);
    converted = next;
    return delta;
  });
  if (booked.some(value => !isUsableMoney(value)) || (foreign && !isUsableMoney(converted)))
    throw new Error(moneyRangeText());

  const group = id("split");
  const { parts: _parts, action: _action, ...common } = input;
  void _parts;
  void _action;
  return cleaned.map((part, index) => {
    const row = upsertTransaction(
      state,
      {
        ...common,
        categoryId: part.categoryId,
        entryCurrency: account.currency,
        amount: String(booked[index]),
        splitGroupId: group
      },
      "POST"
    );
    if (foreign) row.original = { amount: part.amount, currency: input.entryCurrency, rate };
    return row;
  });
}

// Перевод остатка и архивирование — одна запись книги. При отказе любой
// части клиент отбрасывает всю рабочую копию, повтор не дублирует перевод.
export function archiveAccount(state: LocalState, body: unknown) {
  const input = toFormObject(body);
  const account = state.accounts.find((item) => item.id === input.id && !item.isArchived);
  if (!account || input.expectedBalance === undefined) throw new Error(apiText("api.edit.stale"));
  checkEdit(account, input, account.balance);
  if (account.balance !== 0 && input.destination !== "writeOff") {
    const positive = account.balance > 0;
    createTransfer(state, {
      ...(positive ? { amount: account.balance } : { toAmount: -account.balance }),
      fromAccountId: positive ? account.id : input.destination,
      toAccountId: positive ? input.destination : account.id,
      description: input.description
    });
  }
  state.accounts = state.accounts.map((item) =>
    item.id === account.id ? { ...item, isArchived: true, archivedOn: isoDay(new Date()) } : item
  );
  return { archived: true };
}

/**
 * Сверка с банком: остаток в банке другой — разница записывается одной
 * операцией «Сверка с банком», и остаток счёта становится банковским. Не
 * правкой остатка втихую: тогда деньги взялись бы ниоткуда, и ни итоги, ни
 * история не знали бы, куда они делись.
 */
export function reconcileAccount(state: LocalState, body: unknown) {
  const input = toFormObject(body);
  const account = state.accounts.find((item) => item.id === input.id && !item.isArchived);
  if (!account) throw new Error(apiText("api.account.notFound"));
  checkEdit(account, input, account.balance);
  if (!String(input.balance ?? "").trim()) throw new Error(apiText("api.reconcile.bankNumber"));
  const bank = Number(
    String(input.balance ?? "")
      .replace(/[\s\u00a0]/g, "")
      .replace(",", ".")
  );
  if (!Number.isFinite(bank)) throw new Error(apiText("api.reconcile.bankNumber"));
  const difference = roundMoney(bank - account.balance);
  if (difference === 0) return { recorded: false };
  const kind = difference > 0 ? "INCOME" : "EXPENSE";
  const category = findOrCreateAppCategory(state, RECONCILE_CATEGORY_KEY, kind);
  const tx = upsertTransaction(
    state,
    {
      type: kind,
      amount: String(Math.abs(difference)),
      accountId: account.id,
      categoryId: category.id,
      date: isoDay(new Date()),
      description: dataText("data.tx.reconcile"),
      noTrip: "1"
    },
    "POST"
  );
  tx.origin = "reconciliation";
  return { recorded: true, id: tx.id, difference };
}

/**
 * «Это перевод»: две готовые операции — трата с одного своего счёта и доход
 * на другой — становятся одним переводом. Деньги на счетах не двигаются:
 * обе строки уже провели их. Меняется только то, как их считают итоги.
 */
export function linkTransfer(state: LocalState, body: unknown) {
  const input = toFormObject(body);
  const expense = state.transactions.find((item) => item.id === input.expenseId);
  const income = state.transactions.find((item) => item.id === input.incomeId);
  if (!expense || !income) throw new Error(apiText("api.transfer.oneGone"));
  if (expense.type !== "EXPENSE" || income.type !== "INCOME")
    throw new Error(apiText("api.transfer.shape"));
  if (saleIds(state).has(income.id))
    throw new Error(apiText("api.transfer.shape"));
  if (expense.splitGroupId || income.splitGroupId || expense.liabilityId || income.liabilityId)
    throw new Error(apiText("api.transfer.shape"));
  if (transferKeyOf(expense) || transferKeyOf(income))
    throw new Error(apiText("api.transfer.alreadyLinked"));
  if (expense.account.id === income.account.id)
    throw new Error(apiText("api.transfer.sameAccount"));
  const source = state.accounts.find((account) => account.id === expense.account.id);
  const target = state.accounts.find((account) => account.id === income.account.id);
  if (!source || !target || source.isArchived || target.isArchived)
    throw new Error(apiText("api.transfer.archived"));
  if (source.currency !== target.currency) throw new Error(apiText("api.transfer.currencyLocked"));
  if (Math.abs(expense.amount - income.amount) >= 0.005)
    throw new Error(apiText("api.transfer.amountMismatch"));
  const transferId = id("transfer");
  const out = findOrCreateAppCategory(state, TRANSFER_CATEGORY_KEY, "EXPENSE");
  const into = findOrCreateAppCategory(state, TRANSFER_CATEGORY_KEY, "INCOME");
  attachTransfers(state, [{ expense, income, transferId }], out, into);
  return { transferId };
}

export function attachTransfers(
  state: LocalState,
  pairs: Array<{ expense: TransactionRow; income: TransactionRow; transferId: string }>,
  out: TransactionRow["category"],
  into: TransactionRow["category"]
) {
  const replacements = new Map<string, TransactionRow>();
  const asTransfer = (
    transferId: string,
    row: TransactionRow,
    category: { id: string; label: string; color: string; icon?: string }
  ): TransactionRow => {
    // Кто платил и «общая трата» — про траты; у перевода их нет.
    const { memberId: _member, shared: _shared, ...rest } = row;
    void _member;
    void _shared;
    return {
      ...rest,
      transferId,
      category: {
        id: category.id,
        label: category.label,
        color: category.color,
        ...(category.icon ? { icon: category.icon } : {})
      }
    };
  };
  for (const { expense, income, transferId } of pairs) {
    replacements.set(expense.id, asTransfer(transferId, expense, out));
    replacements.set(income.id, asTransfer(transferId, income, into));
  }
  state.transactions = state.transactions.map((row) => replacements.get(row.id) ?? row);
}

export function createTransfer(state: LocalState, body: unknown) {
  const input = toFormObject(body);
  const fromAccount = state.accounts.find(
    (item) => item.id === input.fromAccountId && !item.isArchived
  );
  const toAccount = state.accounts.find(
    (item) => item.id === input.toAccountId && !item.isArchived
  );
  if (!fromAccount || !toAccount) throw new Error(apiText("api.transfer.pickAccounts"));
  if (fromAccount.id === toAccount.id) throw new Error(apiText("api.transfer.distinct"));

  // Money moving between currencies is still the same money: 100 $ leaving a
  // dollar card arrives as roubles, not as 100 ₽. Both halves used to carry
  // the typed amount, so a transfer either invented or destroyed the
  // difference — and the capital line moved on an operation that must leave
  // it exactly where it was.
  //
  // `toAmount` — сколько должно ПРИЙТИ, в валюте счёта зачисления: так
  // закрывается минус перед архивом. Карта −100 $ гасилась «переводом 100» с
  // рублёвого счёта — списывалось 100 ₽, приходило 1,11 $, и карта уходила в
  // архив с долгом почти в 99 $, выпав из капитала.
  const rates = ratesOf(state);
  const wanted =
    input.toAmount !== undefined && input.toAmount !== "" ? roundMoney(Number(input.toAmount)) : null;
  const amount =
    wanted === null
      ? roundMoney(Number(input.amount))
      : Math.ceil(convert(wanted, toAccount.currency, fromAccount.currency, rates) * 100 - 1e-6) /
        100;
  if (!isUsableMoney(amount) || (wanted !== null && !isUsableMoney(wanted)))
    throw new Error(moneyRangeText());
  if ((input.expectedCurrency && input.expectedCurrency !== fromAccount.currency) ||
      (input.expectedTarget && input.expectedTarget !== toAccount.currency))
    throw new Error(apiText("api.ledger.currencyChanged"));
  const manual = fromAccount.currency !== toAccount.currency && input.fxRate !== undefined && wanted === null;
  const rate = manual ? parseRate(input.fxRate) : undefined;
  const credited = rate === undefined
    ? wanted ?? roundMoney(convert(amount, fromAccount.currency, toAccount.currency, rates))
    : exchange(amount, fromAccount.currency, toAccount.currency, rate);

  if (!isUsableMoney(credited)) throw new Error(moneyRangeText());
  const transferId = id("transfer");
  const expenseCategory = findOrCreateAppCategory(state, TRANSFER_CATEGORY_KEY, "EXPENSE");
  const incomeCategory = findOrCreateAppCategory(state, TRANSFER_CATEGORY_KEY, "INCOME");
  const description =
    input.description?.trim() ||
    dataText("data.tx.transfer", undefined, { from: fromAccount.name, to: toAccount.name });
  const date = input.date || new Date().toISOString();
  const expense = upsertTransaction(
    state,
    {
      amount: String(amount),
      type: "EXPENSE",
      accountId: fromAccount.id,
      categoryId: expenseCategory.id,
      date,
      transferId,
      description: `${description} [transfer:${transferId}]`
    },
    "POST"
  );
  const income = upsertTransaction(
    state,
    {
      amount: String(credited),
      type: "INCOME",
      accountId: toAccount.id,
      categoryId: incomeCategory.id,
      date,
      transferId,
      description: `${description} [transfer:${transferId}]`
    },
    "POST"
  );

  if (fromAccount.currency !== toAccount.currency) {
    // Курс нужен и для автоматического обмена. При правке нельзя выводить
    // его из округлённых сумм: 1 ₽ → 0,01 $ не означает курс 100 ₽ за доллар.
    const bookedRate = rate ?? quote(fromAccount.currency, toAccount.currency, rates).rate;
    expense.transferRate = bookedRate;
    income.transferRate = bookedRate;
  }
  return { transferId, transactions: [expense, income] };
}

/**
 * Вернуть только что удалённую операцию — той же строкой, с тем же номером,
 * временем записи и метками, — и вернуть её деньги на счёт. Это «Отменить»
 * после удаления: раньше удаление спрашивало подтверждение, а теперь просто
 * удаляет, и отменить его должно быть можно.
 *
 * Фото чека здесь не возвращается: оно удаляется отдельно, и экран кладёт его
 * обратно своим запросом. Повторный возврат ничего не делает — второе нажатие
 * не удвоит деньги.
 */
export function restoreTransaction(state: LocalState, body: unknown): TransactionRow {
  const raw = (body as { transaction?: unknown })?.transaction;
  const parsed = transactionRowSchema
    .omit({ updatedAt: true })
    .safeParse(typeof raw === "string" ? JSON.parse(raw) : raw);
  if (!parsed.success) throw new Error(apiText("api.tx.restoreFailed"));
  const { photo: _photo, ...row } = parsed.data as TransactionRow;
  void _photo;
  const account = state.accounts.find((item) => item.id === row.account.id && !item.isArchived);
  const category = state.categories.find((item) => item.id === row.category.id);
  if (!account || !category) throw new Error(apiText("api.tx.restoreOrphan"));
  if (state.transactions.some((item) => item.id === row.id)) return row;
  state.transactions = [row, ...state.transactions];
  applyBalance(state, account.id, row.type === "INCOME" ? row.amount : -row.amount);
  applyDebtPayment(state, row, -1);
  return row;
}

/**
 * Вернуть из корзины операцию, чей счёт возвращается тем же возвратом.
 *
 * Счёт приезжает из корзины с остатком, в котором эта операция уже сидит, —
 * проводить её по счёту второй раз значило бы удвоить деньги. А вот долг она
 * уменьшает как обычно: платёж из корзины снимается с долга при любом порядке
 * возврата, и без этого «вернул счёт и платёж разом» оставлял долг таким,
 * будто платежа нет, а «сначала счёт, потом платёж» — уменьшенным.
 */
export function restoreTransactionOnReturnedAccount(state: LocalState, raw: unknown): void {
  const row = transactionRowSchema.omit({ updatedAt: true }).parse(raw) as TransactionRow;
  if (state.transactions.some((item) => item.id === row.id)) return;
  state.transactions = [row, ...state.transactions];
  applyDebtPayment(state, row, -1);
}

/**
 * Долг вернули из корзины — снять с него платежи, которые лежат в корзине, но
 * сидят в его остатке.
 *
 * Остаток долга в корзине — такой, каким он был в миг удаления, вместе со
 * всеми платежами, жившими в тот миг. Платёж, удалённый ПОСЛЕ долга (или
 * вместе с ним, одной сверкой), из долга не вычитался: долга уже не было, и
 * вернуть ему было нечего (см. applyDebtPayment). Возвращённый как есть, такой
 * долг считал бы платёж, которого в книге нет, а возврат самого платежа снял
 * бы его второй раз.
 *
 * Поэтому долг после возврата не держит ни одного платежа из корзины, а каждый
 * возвращённый платёж снимается с него обычным порядком — сразу же этим
 * возвратом или любым следующим. Платёж, удалённый, пока долг жил, уже вернул
 * долгу свою долю при удалении — его не трогаем.
 */
export function releaseTrashedPayments(
  state: LocalState,
  liability: { key: string; deletedAt: string },
  trashed: ReadonlyArray<{ collection: string; row: Record<string, unknown>; deletedAt: string }>
): void {
  for (const entry of trashed) {
    if (entry.collection !== "transactions") continue;
    if (entry.deletedAt < liability.deletedAt) continue;
    const parsed = transactionRowSchema.omit({ updatedAt: true }).safeParse(entry.row);
    if (!parsed.success) continue;
    const row = parsed.data as TransactionRow;
    if (row.liabilityId !== liability.key || row.type !== "EXPENSE") continue;
    // Живой платёж в книге — это не платёж из корзины, он посчитан честно.
    if (state.transactions.some((item) => item.id === row.id)) continue;
    applyDebtPayment(state, row, 1);
  }
}

export function deleteTransaction(state: LocalState, transactionId: string, undoSale = false) {
  if (!undoSale && saleIds(state).has(transactionId))
    throw new Error(apiText("api.inv.linkedSale"));
  const existing = state.transactions.find((item) => item.id === transactionId);
  if (!existing) return;
  reverseTransaction(state, existing);
  state.transactions = state.transactions.filter((item) => item.id !== transactionId);
}

export function reverseTransaction(state: LocalState, existing: TransactionRow) {
  applyBalance(
    state,
    existing.account.id,
    existing.type === "INCOME" ? -existing.amount : existing.amount
  );
  applyDebtPayment(state, existing, 1);
}

/**
 * Платёж по долгу держит долг в согласии с собой: удалили платёж — долг снова
 * больше (sign = 1), вернули из корзины или поправили сумму — меньше (−1).
 * Раньше удаление возвращало деньги на счёт, а долг оставался уменьшенным.
 * Сумма операции — в валюте счёта, долг — в своей: пересчёт по курсу.
 *
 * Долг не уходит ниже нуля, поэтому платёж уменьшает его не всегда на всю
 * свою сумму: долг 100, заплатили 150 — долг 0, а уменьшился он на 100.
 * Сколько платёж снял на самом деле, операция помнит (`debtApplied`, в
 * валюте долга), и при удалении долгу возвращается ровно это. Возврат всей
 * суммы делал из долга 100 после удаления переплаты долг 150.
 */
export function applyDebtPayment(
  state: LocalState,
  row: Pick<TransactionRow, "id" | "amount" | "type" | "account" | "liabilityId" | "debtApplied" | "debtPaymentAmount" | "date" | "original">,
  sign: 1 | -1
) {
  if (!row.liabilityId || row.type !== "EXPENSE") return;
  const liability = state.liabilities.find((item) => item.id === row.liabilityId);
  if (!liability) return;
  const setBalance = (balance: number) => {
    state.liabilities = state.liabilities.map((item) =>
      item.id === liability.id
        ? {
            ...item,
            balance: Math.max(0, roundMoney(balance)),
            ...(sign === -1 && row.date.slice(0, 7) === monthKeyOf(new Date())
              ? { lastPaidMonth: row.date.slice(0, 7) }
              : {})
          }
        : item
    );
  };

  if (sign === 1) {
    let back = roundMoney(liability.balance +
      (row.debtApplied ?? debtCurrencyAmount(state, row, liability.currency)));
    if (row.debtApplied === undefined && liability.originalAmount > 0)
      back = Math.min(back, liability.originalAmount);
    // Deleting an earlier payment reopens principal. Allocate any excess
    // from surviving payments at their original rates, never today's rate.
    const sameCurrency = new Set(state.accounts.filter(a => a.currency === liability.currency).map(a => a.id));
    const candidates = state.transactions.filter(other =>
      other.id !== row.id && other.liabilityId === liability.id &&
      other.type === "EXPENSE" && other.debtApplied !== undefined
    ).sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    for (const other of candidates) {
      if (back <= 0) break;
      const applied = other.debtApplied!;
      const paid = other.debtPaymentAmount ??
        (other.original?.currency === liability.currency ? other.original.amount :
          sameCurrency.has(other.account.id) ? other.amount : applied);
      const extra = Math.min(back, roundMoney(paid - applied));
      if (extra <= 0) continue;
      recordDebtApplied(state, other.id, applied + extra, paid);
      back = roundMoney(back - extra);
    }
    setBalance(back);
    return;
  }

  // A conflict resolution may replace the booked amount but retain fields
  // from the previous revision. In the debt currency the amount on the
  // statement is authoritative. Only cross-currency postings need the
  // stored historical conversion.
  const paid = row.original?.currency === liability.currency ? row.original.amount :
    state.accounts.some(a => a.id === row.account.id && a.currency === liability.currency)
      ? row.amount
      : row.debtPaymentAmount ?? row.debtApplied ?? debtCurrencyAmount(state, row, liability.currency);
  const applied = roundMoney(
    Math.min(
      paid,
      Math.max(liability.balance, 0)
    )
  );
  setBalance(liability.balance - applied);
  recordDebtApplied(state, row.id, applied, paid);
}

/** Сумма платежа в валюте долга: операция записана в валюте своего счёта. */
function debtCurrencyAmount(
  state: LocalState,
  row: Pick<TransactionRow, "amount" | "account" | "original">,
  debtCurrency: string
) {
  if (row.original?.currency === debtCurrency) return row.original.amount;
  const currency =
    state.accounts.find((item) => item.id === row.account.id)?.currency ?? debtCurrency;
  return convert(row.amount, currency, debtCurrency, ratesOf(state));
}

/** Запомнить у операции, на сколько она уменьшила долг (см. applyDebtPayment). */
export function recordDebtApplied(state: LocalState, transactionId: string, applied: number, paid = applied) {
  state.transactions = state.transactions.map((item) =>
    item.id === transactionId ? { ...item, debtApplied: roundMoney(applied),
      ...(roundMoney(paid) > 0 ? { debtPaymentAmount: roundMoney(paid) } : {}) } : item
  );
}

export { balanceHistoryPage, accountsPage, transactionsPage, importReferences, watchRows } from "./ledger-views";
