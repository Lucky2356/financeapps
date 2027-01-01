import type { AccountsPageData, ImportPageData, TransactionsPageData } from "@/lib/data";
import { criteriaFromParams, matchesCriteria } from "@/lib/transactions/filter";
import { parseSort, transactionWindow } from "@/lib/transactions/sort";
import { parseSearch } from "@/lib/transactions/search";
import { baseAmountContext, baseAmountOf, isSingleCurrency } from "@/lib/transactions/base-amount";
import type { WatchRow } from "@/lib/analytics/watchdog";
import { afterSnapshot, balanceHistory } from "@/lib/accounts/balance-history";
import { futureDated } from "@/lib/transactions/date";
import { convert } from "@/lib/currency";
import { addBooked, roundMoney } from "@/lib/utils";
import { isTransferCategoryLabel, isTransfer } from "@/lib/transactions/transfers";
import type { TransactionRow } from "@/types/finance";
import { type LocalState, isBackupReminderDue, SAVINGS_ACCOUNT_TYPES } from "./state";
import { saleIds, ratesOf, sumInBase } from "./money";

/**
 * История остатка (lib/accounts/balance-history.ts) — по счетам в их валюте
 * и итогом в основной: все деньги и подушка (сбережения и цели).
 */
export function balanceHistoryPage(state: LocalState, months: string[], through?: string) {
  const rates = ratesOf(state);
  const archived = new Map(state.accounts.filter(a => a.isArchived).map(a => [a.id, a.archivedOn]));
  // Before archive dates were stored, a zeroed account's closing transfer
  // is the latest reliable boundary. Do not invent a date for a write-off.
  if (archived.size) {
    const legacy = new Set(state.accounts.filter(a => a.isArchived && !a.archivedOn && !a.balance).map(a => a.id));
    if (legacy.size) for (const row of state.transactions) {
      if (legacy.has(row.account.id) && isTransfer(row) && row.date > (archived.get(row.account.id) ?? ""))
        archived.set(row.account.id, row.date.slice(0, 10));
    }
  }
  const live = state.accounts.filter(a => !a.isArchived ||
    (archived.get(a.id) && months.some(m => afterSnapshot(archived.get(a.id)!, m, through))));
  const history = balanceHistory({
    through,
    accounts: live.map((account) => ({
      id: account.id,
      name: account.name,
      type: account.type,
      currency: account.currency,
      balance: account.balance
    })),
    flows: (function* () {
      for (const row of state.transactions) {
        yield {
          accountId: row.account.id,
          date: row.date,
          signed: row.type === "INCOME" ? row.amount : -row.amount
        };
      }
      for (const d of state.investments.purchaseDebits ?? []) {
        yield { accountId: d.accountId, date: d.date, signed: -d.amount };
        if (d.reversedOn) yield { accountId: d.accountId, date: d.reversedOn, signed: d.amount };
      }
    })(),
    goalsNow: state.goals.reduce((sum, goal) => sum + goal.currentAmount, 0),
    // Пополнение цели снимает деньги со счёта — в истории счёта это видно,
    // а в целях деньги прибывают.
    goalMovements: (state.goalMovements ?? []).map((item) => ({
      date: item.date,
      amount: item.amount
    })),
    months
  });
  // Пополнение цели — минус на счёте без операции: учесть его в счёте.
  // Движение цели записано в основной валюте, а счёт ведётся в своей: 100 $,
  // отложенные с долларовой карты, прибавлялись к её прошлому как 9 000 $.
  for (const movement of state.goalMovements ?? []) {
    const account = history.accounts.find((item) => item.id === movement.accountId);
    if (!account) continue;
    const amount =
      movement.accountCurrency === account.currency && movement.accountDelta !== undefined
        ? -movement.accountDelta
        : convert(movement.amount, state.currency, account.currency, rates);
    account.values = account.values.map((value, index) =>
      afterSnapshot(movement.date, months[index], through) ? roundMoney(value + amount) : value
    );
  }
  for (const account of history.accounts) {
    const closed = archived.get(account.id);
    if (!closed) continue;
    account.values = account.values.map((value, i) => afterSnapshot(closed, months[i], through) ? value : 0);
    account.balance = 0;
  }
  const inBase = (amount: number, currency: string) =>
    convert(amount, currency, state.currency, rates);
  const total = months.map((_, index) =>
    roundMoney(
      history.accounts.reduce((sum, item) => sum + inBase(item.values[index], item.currency), 0) +
        history.goals[index]
    )
  );
  const cushion = months.map((_, index) =>
    roundMoney(
      history.accounts
        .filter((item) => SAVINGS_ACCOUNT_TYPES.includes(item.type))
        .reduce((sum, item) => sum + inBase(item.values[index], item.currency), 0) +
        history.goals[index]
    )
  );
  return { currency: state.currency, ...history, total, cushion };
}

export function accountsPage(state: LocalState): AccountsPageData {
  const accounts = state.accounts.filter((account) => !account.isArchived);
  const rates = ratesOf(state);
  return {
    source: "database",
    // Счёт в другой валюте несёт ещё и остаток в основной: плитки «Карты»,
    // «Наличные», «Накопления» складывали 100 $ с рублями как 100 ₽. Копия, а
    // не правка: строки книги этого поля не хранят.
    accounts: accounts.map((account) =>
      account.currency === state.currency
        ? account
        : {
            ...account,
            baseBalance: roundMoney(
              convert(account.balance, account.currency, state.currency, rates)
            )
          }
    ),
    totalBalance: sumInBase(state, accounts),
    currency: state.currency
  };
}

export function transactionsPage(
  state: LocalState,
  searchParams: URLSearchParams
): TransactionsPageData {
  // Номер страницы и её размер — из адреса, а адрес пишет кто угодно: на
  // `page=abc` или `limit=xyz` получался NaN, и список выходил пустым.
  const askedPage = Math.floor(Number(searchParams.get("page") || 1));
  const askedLimit = Math.floor(Number(searchParams.get("limit") || 20));
  // `limit=all` hands back the whole filtered ledger. Exporting and looking
  // for duplicates need every row, and asking for a page of twenty and
  // treating it as the ledger is how a CSV export came out twenty rows long.
  const wantsEverything = searchParams.get("limit") === "all";
  const limit = wantsEverything
    ? Number.MAX_SAFE_INTEGER
    : Math.min(100, Math.max(10, Number.isFinite(askedLimit) ? askedLimit : 20));
  const criteria = criteriaFromParams(searchParams);
  const debtId = searchParams.get("liabilityId");
  const sales = saleIds(state);
  const omitSales = criteria.type === "INCOME" || searchParams.get("excludeSales") === "1";
  const noTransfers = searchParams.get("excludeTransfers") === "1";
  const filters = {
    from: criteria.from,
    to: criteria.to,
    type: criteria.type ?? "ALL",
    categoryId: searchParams.get("categoryId") || undefined,
    accountId: criteria.accountId,
    q: criteria.q,
    minAmount: criteria.minAmount,
    maxAmount: criteria.maxAmount,
    page: 1,
    limit
  };
  // The rows keep the amount as it was recorded — a dollar operation reads
  // as dollars — and carry what it is worth in the base currency beside it,
  // so the totals above the list add up like every other total in the app.
  const context = baseAmountContext(state.accounts, ratesOf(state), state.currency);
  const single = isSingleCurrency(context);
  const amountOf = (row: TransactionRow) => single ? row.amount : baseAmountOf(row, context);
  const search = criteria.q ? parseSearch(criteria.q) : undefined;
  const requested = Math.max(1, Number.isFinite(askedPage) ? askedPage : 1);
  const order = transactionWindow<TransactionRow>(parseSort(searchParams.get("sort")), requested * limit);
  let total = 0;

  // Итоги — по всему отфильтрованному, а не по странице (см. TransactionsPageData).
  //
  // И без переводов между своими счетами — как в аналитике: перевод не доход
  // и не трата, а пара строк «ушло — пришло». Прежде месяц с переводом на
  // вклад показывал над списком «расход» больше, чем аналитика за тот же
  // месяц. Строки переводов в списке остаются; в итог они входят, когда о них
  // и спрашивают: фильтр «переводы», категория переводов — или фильтр по
  // счёту, для которого перевод с него — настоящий уход денег.
  // Категорий переводов две — расходная и доходная, — и выбрана может быть любая.
  const transferCategoryIds = state.categories
    .filter((category) => isTransferCategoryLabel(category.label))
    .map((category) => category.id);
  const dayTotals: NonNullable<TransactionsPageData["dayTotals"]> = {};
  const countTransfers =
    searchParams.get("includeTransfers") === "1" ||
    criteria.type === "TRANSFER" ||
    Boolean(criteria.accountId) ||
    transferCategoryIds.some((id) => criteria.categoryIds?.includes(id));
  const totals = { income: 0, expense: 0 };
  for (const row of state.transactions) {
    if ((omitSales && sales.has(row.id)) ||
        (debtId && row.liabilityId !== debtId) ||
        (noTransfers && isTransfer(row))) continue;
    // Search, ranking and totals share one conversion, retained for this row only.
    let converted: number | undefined;
    const value = () => (converted ??= amountOf(row));
    if (!matchesCriteria(row, criteria, value, search)) continue;
    const amount = value();
    order.add(row, amount);
    total++;
    const day = row.date.slice(0, 10);
    const daily = (dayTotals[day] ??= { income: 0, expense: 0 });
    if (sales.has(row.id) || (!countTransfers && isTransfer(row))) continue;
    const side = row.type === "INCOME" ? "income" : "expense";
    daily[side] = addBooked(daily[side], amount);
    totals[side] = addBooked(totals[side], amount);
  }
  totals.income = roundMoney(totals.income);
  totals.expense = roundMoney(totals.expense);

  const debtNames = new Map(state.liabilities.map((d) => [d.id, d.name]));
  const page = Math.min(requested, Math.max(1, Math.ceil(total / limit)));
  filters.page = page;
  const start = (page - 1) * limit;
  const rows = order.page(start, limit);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const base = amountOf(row);
    const currency = context.currencyOf.get(row.account.id);
    const display = currency && currency !== state.currency
      ? { ...row, accountCurrency: currency, baseAmount: base }
      : row;
    rows[i] = sales.has(row.id) ? { ...display, investmentSale: true } : row.liabilityId
      ? { ...display, liabilityName: debtNames.get(row.liabilityId) }
      : display;
  }

  return {
    source: "database",
    currency: state.currency,
    transactions: rows,
    dayTotals,
    accounts: accountsPage(state).accounts,
    categories: [...state.categories],
    rules: [...state.rules],
    filters,
    // Counted over the WHOLE ledger, not the filtered page: the screen opens
    // on the current month, so an operation dated a year out is not merely
    // easy to miss — it is not on the page at all, while its money has
    // already left the balance.
    // This notice describes the effect on account balances. A receipt can
    // keep its historical rate for expenses while cash is valued at today's rate.
    futureDated: futureDated(state.transactions, new Date(), (row) =>
      single ? row.amount : baseAmountOf({ account: row.account, amount: row.amount }, context)
    ),
    totals,
    pagination: {
      page,
      limit: wantsEverything ? total : limit,
      total,
      hasPreviousPage: page > 1,
      hasNextPage: !wantsEverything && start + limit < total
    }
  };
}

export function importReferences(state: LocalState): ImportPageData {
  return {
    source: "database",
    accounts: accountsPage(state).accounts,
    categories: [...state.categories],
    currency: state.currency,
    currencyRates: ratesOf(state),
    lastBackupAt: state.lastBackupAt,
    backupReminderDue: isBackupReminderDue(state.lastBackupAt)
  };
}

/** Операции для сторожа: подписка ли категория — из справочника. */
export function watchRows(state: LocalState): WatchRow[] {
  const subscription = new Set(
    state.categories.filter((category) => category.isSubscription).map((category) => category.id)
  );
  return state.transactions.map((row) => ({
    id: row.id,
    type: row.type === "INCOME" ? "INCOME" : "EXPENSE",
    date: row.date,
    amount: row.amount,
    description: row.description,
    categoryId: row.category.id,
    category: row.category.label,
    accountId: row.account.id,
    isSubscription: subscription.has(row.category.id),
    recurringId: row.recurringId ?? null,
    transferId: row.transferId ?? null,
    splitGroupId: row.splitGroupId ?? null
  }));
}
