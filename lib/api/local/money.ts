import { apiText } from "@/lib/i18n/api-text";
import { instalment } from "@/lib/debts/instalment";
// Деньги в базовой валюте: таблица курсов, суммы по счетам, пересчёт операций
// на чтение и движение баланса. На этом стоят все остальные разделы.

import { id } from "@/lib/api/local/helpers";
import {
  convert,
  DEFAULT_CURRENCY_RATES,
  isSupportedCurrency,
  type CurrencyRates
} from "@/lib/currency";
import { roundMoney } from "@/lib/utils";
import { DEFAULT_CATEGORY_COLOR } from "@/lib/categories/palette";
import {
  baseAmountContext,
  baseAmountOf,
  isSingleCurrency,
  toBaseRows
} from "@/lib/transactions/base-amount";
import { countableRows } from "@/lib/transactions/transfers";
import { dataText, dataVariants } from "@/lib/i18n/data-text";
import {
  type CategoryOption,
  type LocalState,
  DEFAULT_IMPORT_ACCOUNT
} from "@/lib/api/local/state";

export function applyBalance(state: LocalState, accountId: string, delta: number) {
  state.accounts = state.accounts.map((account) => {
    if (account.id !== accountId) return account;
    if (account.isArchived) throw new Error(apiText("api.account.archived"));
    return { ...account, balance: roundMoney(account.balance + delta) };
  });
}

/** Имя счёта из файла — так, как его запишет findOrCreateAccount. */
function importedAccountLabel(name: string) {
  return name.trim().slice(0, 60) || DEFAULT_IMPORT_ACCOUNT;
}

/**
 * The account a CSV row names, made if it is not there yet. Balances follow
 * from the operations posted onto it, so a new account starts at zero and
 * ends up holding exactly what was imported into it.
 *
 * `currency` — валюта из столбца файла: новый счёт заводится в ней, а не в
 * основной. Своя выгрузка пишет её в каждой строке, и долларовый счёт,
 * загруженный в новый профиль, иначе становился рублёвым с теми же числами.
 * Найденный счёт свою валюту не меняет.
 */
export function findOrCreateAccount(
  state: LocalState,
  name: string,
  aliases: string[] = [],
  currency?: string
) {
  const label = importedAccountLabel(name);
  const names = new Set([label, ...aliases].map((item) => item.toLowerCase()));
  const existing = state.accounts.find(
    (item) => !item.isArchived && names.has(item.name.toLowerCase())
  );
  if (existing) return existing;
  const code = currency?.trim().toUpperCase() ?? "";
  const account = {
    id: id("account"),
    name: label,
    type: "DEBIT_CARD" as const,
    balance: 0,
    currency: isSupportedCurrency(code) ? code : state.currency
  };
  state.accounts = [...state.accounts, account];
  return account;
}

/**
 * Счёт в архиве с этим именем — если открытого с таким именем нет. Импорт
 * сличает с ним повторы: выписка карты, убранной в архив, загруженная снова,
 * иначе ложилась целиком на новый счёт с тем же именем — вдвое.
 */
export function archivedAccountNamed(state: LocalState, name: string) {
  const label = importedAccountLabel(name).toLowerCase();
  if (state.accounts.some((item) => !item.isArchived && item.name.toLowerCase() === label))
    return undefined;
  return state.accounts.find((item) => item.isArchived && item.name.toLowerCase() === label);
}

/**
 * Категория с этим именем, заведённая, если её ещё нет. `aliases` — другие
 * имена той же категории: так своя категория приложения («Переводы») находится
 * и под английским именем, и под русским, а не заводится второй рядом.
 */
export function findOrCreateCategory(
  state: LocalState,
  name: string,
  kind: "INCOME" | "EXPENSE",
  aliases: string[] = []
) {
  // Длиннее 100 знаков категорию схема книги не примет: текст категории из
  // выписки банка бывает целым предложением, и импорт таких строк при
  // следующем запуске исчезал целиком. Как у счетов — обрезаем.
  const label = name.trim().slice(0, 100);
  const names = new Set([label, ...aliases].map((item) => item.toLowerCase()));
  const existing = state.categories.find(
    (item) => item.kind === kind && names.has(item.label.toLowerCase())
  );
  if (existing) return existing;
  const category = {
    id: id("cat"),
    label,
    kind,
    color: kind === "INCOME" ? "#7ed6b7" : DEFAULT_CATEGORY_COLOR
  } satisfies CategoryOption;
  state.categories = [...state.categories, category];
  return category;
}

/**
 * Своя категория приложения — «Переводы», «Импорт расходов», «Сверка с банком».
 *
 * Ищется под любым из её имён: книгу ведут и с русского устройства, и с
 * английского, и «Переводы», заведённые одним, второе обязано найти, а не
 * завести рядом «Transfers». Не нашлась — заводится на языке интерфейса.
 */
export function findOrCreateAppCategory(
  state: LocalState,
  key: string,
  kind: "INCOME" | "EXPENSE"
) {
  return findOrCreateCategory(state, dataText(key), kind, dataVariants(key));
}

/** Свой счёт приложения (счёт «Импорт») — так же, как findOrCreateAppCategory. */
export function findOrCreateAppAccount(state: LocalState, key: string) {
  return findOrCreateAccount(state, dataText(key), dataVariants(key));
}

// Cached FX table (RUB per unit) for cross-currency aggregation. Falls back to
// the built-in defaults if a refresh has not populated it yet.
export function ratesOf(state: LocalState): CurrencyRates {
  const rates = state.currencyRates;
  return { ...DEFAULT_CURRENCY_RATES, ...rates };
}

// Sums a list of {balance, currency} items into the base currency (RUB) so a
// mixed-currency total is a single honest number, not raw digits added up.
export function sumInBase(
  state: LocalState,
  items: Array<{ balance: number; currency: string }>
): number {
  const rates = ratesOf(state);
  return roundMoney(
    items.reduce(
      (sum, item) => sum + convert(item.balance, item.currency, state.currency, rates),
      0
    )
  );
}

type LiabilityInBase = {
  name: string;
  id: string;
  lastPaidMonth?: string;
  remainingDue?: number;
  futureDue?: Record<string, number>;
  balance: number;
  originalAmount: number;
  minPayment: number;
  currency: string;
};

/**
 * Долг, пересчитанный в основную валюту: остаток, исходная сумма и платёж.
 *
 * Долг хранится в своей валюте, и прогноз с планом брали его числа как есть:
 * кредит 500 $ в месяц при рублёвом учёте ложился в прогноз платежом 500 ₽
 * вместо 45 000 ₽ (по 90), и «до зарплаты» с «можно тратить» обещали лишние
 * 44 500 ₽. Строки операций и шаблонов пересчитываются при чтении (inBase),
 * долги туда не входили.
 */
export function debtInBase<T extends LiabilityInBase>(state: LocalState, liability: T): T {
  liability = instalment(liability, state.transactions);
  if (liability.currency === state.currency) return liability;
  const rates = ratesOf(state);
  const inBase = (amount: number) =>
    roundMoney(convert(amount, liability.currency, state.currency, rates));
  return {
    ...liability,
    balance: inBase(liability.balance),
    originalAmount: inBase(liability.originalAmount),
    minPayment: inBase(liability.minPayment),
    ...(liability.futureDue ? { futureDue: Object.fromEntries(
      Object.entries(liability.futureDue).map(([month, amount]) => [month, inBase(amount)])
    ) } : {}),
    ...(liability.remainingDue ? { remainingDue: inBase(liability.remainingDue) } : {}),
    currency: state.currency
  };
}

// The same state with transfers between own accounts left out of the
// operations, so everything derived downstream — month totals, category
// breakdowns, budget spending, the health score — counts the same rows. The
// balances are untouched, and so is capital: a transfer never changed them.
/**
 * The same document with every operation's amount expressed in the base
 * currency.
 *
 * An operation is stored in the currency of its account — a dollar card keeps
 * 100, not what that is worth in roubles. Balances were converted before they
 * were summed; operations were not, so every total built on them added
 * dollars to roubles as though they were the same unit. The conversion
 * happens here, once, on the way into the read paths; a ledger already in one
 * currency is handed back untouched and pays nothing for this.
 */
export function saleIds(state: LocalState) {
  const ids = new Set<string>();
  for (const event of state.realizedInvestmentEvents ?? []) {
    if (event.type === "SELL" && event.soldFrom?.transactionId) ids.add(event.soldFrom.transactionId);
  }
  return ids;
}

export function inBase(state: LocalState): LocalState {
  const sales = saleIds(state);
  if (sales.size) state = { ...state, transactions: state.transactions.map(row =>
    sales.has(row.id) ? { ...row, investmentSale: true } : row) };
  const context = baseAmountContext(state.accounts, ratesOf(state), state.currency);
  if (isSingleCurrency(context)) return state;

  return {
    ...state,
    transactions: toBaseRows(state.transactions, context),
    // A recurring template spends from the same account, so it carries the
    // same currency and the forecast needs it converted too.
    recurringTransactions: state.recurringTransactions.map((row) => {
      const amount = baseAmountOf({ amount: row.amount, account: row.account }, context);
      return amount === row.amount ? row : { ...row, amount };
    })
  };
}

export function countingState(state: LocalState, includeTransfers: boolean): LocalState {
  return { ...state, transactions: countableRows(state.transactions, includeTransfers) };
}
