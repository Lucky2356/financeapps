// Сводные экраны: главная, лимиты с рекомендациями, прогноз, «можно тратить
// сегодня», аналитика, «что если» и снимки капитала.

import type { AnalyticsData, BudgetsPageData, ForecastPageData } from "@/lib/data";
import { monthlyTotals } from "./monthly-cashflow";
import { monthKeyOf } from "@/lib/api/local/helpers";
import { depositsEndingSoon } from "@/lib/accounts/deposits";
import { activeDebts } from "@/lib/debts/settled";
import { convert } from "@/lib/currency";
import { formatCurrency, formatInputDate } from "@/lib/format";
import { addBooked, percent, roundMoney } from "@/lib/utils";
import { translate } from "@/lib/i18n/catalog";
import { getClientLocale } from "@/lib/i18n/client-locale";
import { intlLocale } from "@/lib/i18n/display-locale";
import { CashflowForecastService, liquidAccountTypes } from "@/services/CashflowForecastService";
import { categoryBreakdown, topCategories } from "@/lib/categories/breakdown";
import { pickBestWorstMonth } from "@/lib/analytics/best-month";
import { paymentAmount } from "@/lib/debts/auto-pay";
import { instalment } from "@/lib/debts/instalment";
import { paymentSteps } from "@/lib/debts/payment-steps";
import { countableRows } from "@/lib/transactions/transfers";
import { isDiscretionaryCategory } from "@/lib/categories/known";
import { FinanceRecommendationService } from "@/services/FinanceRecommendationService";
import { buildAnalyticsDerived } from "@/services/AnalyticsInsightService";
import { buildEmergencyFund } from "@/lib/emergency-fund";
import { buildNetWorthBreakdown, buildNetWorthTrend, computeNetWorth } from "@/lib/net-worth";
import { isoDay, recordSnapshot } from "@/lib/net-worth-snapshots";
import { computeDailyAllowance, type Allowance } from "@/lib/analytics/daily-allowance";
import type { DashboardData, TransactionRow } from "@/types/finance";
import type { WhatIfBase } from "@/lib/whatif/simulate";
import { type LocalState, recomputeLiability, monthStart } from "@/lib/api/local/state";
import { ratesOf, sumInBase } from "@/lib/api/local/money";
import { budgetRows } from "@/lib/api/local/budgets";
import { goalsPage } from "@/lib/api/local/goals";
import { recurringPage } from "@/lib/api/local/recurring";
import { portfolioValueAt, portfolioValueOf, type MarketPrices } from "@/lib/api/local/investments";

export function budgetsPage(state: LocalState, month?: string): BudgetsPageData {
  // "2026-08-01" parses as UTC midnight, and the key is read back in local
  // time — west of Greenwich that is the previous month.
  const targetDate = month ? monthStart(month) : new Date();
  const selectedMonth = monthKeyOf(targetDate);
  const budgets = budgetRows(state, selectedMonth, true);
  const finance = financeInput(state);
  return {
    source: "database",
    budgets,
    categories: [...state.categories],
    recommendations: new FinanceRecommendationService()
      .build(finance, getClientLocale())
      .filter((item) => ["WARNING", "CRITICAL", "INFO"].includes(item.severity)),
    currency: state.currency,
    selectedMonth
  };
}

export function forecastPage(state: LocalState): ForecastPageData {
  const rates = ratesOf(state);
  const schedule = recurringPage(state);
  const result = new CashflowForecastService().build(
    {
      source: "database",
      currency: state.currency,
      // Balances converted to the base currency first: the forecast adds them
      // up, and 1 000 $ counted as 1 000 ₽ corrupts every point on the chart.
      accountCurrencies: new Map(schedule.accounts.map(account => [account.id, account.currency])),
      accounts: schedule.accounts.map((account) => ({
        ...account,
        balance: convert(account.balance, account.currency, state.currency, rates),
        currency: state.currency
      })),
      recurringTransactions: schedule.recurringTransactions,
      interestAccruals: schedule.interestAccruals,
      goals: goalsPage(state).goals,
      liabilities: state.liabilities.map(item => instalment(recomputeLiability(item), state.transactions)),
      convertInstalment: (amount, currency) => convert(amount, currency, state.currency, rates)
    },
    getClientLocale()
  );
  // Вклад кончается на этой неделе — в колокольчик и в уведомления: решить,
  // куда деньги, пока банк не продлил их под меньший процент.
  const locale = getClientLocale();
  const ending = depositsEndingSoon(state.accounts.filter((account) => !account.isArchived)).map(
    ({ account, daysLeft }) => ({
      id: `deposit-${account.id}-${account.depositEndsOn}`,
      title: translate(locale, "deposit.endingTitle", {
        name: account.name,
        when:
          daysLeft === 0
            ? translate(locale, "notif.due.today")
            : daysLeft === 1
              ? translate(locale, "notif.due.tomorrow")
              : translate(locale, "notif.due.inDays", { days: daysLeft })
      }),
      description: translate(locale, "deposit.endingDesc", {
        amount: formatCurrency(account.balance, account.currency)
      }),
      severity: "WARNING" as const
    })
  );
  return ending.length ? { ...result, warnings: [...ending, ...result.warnings] } : result;
}

// Current net worth (liquid + portfolio + goals − debts) — used by the
// daily snapshot recorder (plan B7). Prices come in from outside: they are
// fetched before the write queue, see marketPricesFor.
export function computeNetWorthValue(state: LocalState, prices: MarketPrices): number {
  return computeNetWorth(capitalParts(state, portfolioValueAt(state, prices)));
}

function capitalParts(state: LocalState, portfolioValue: number) {
  return {
    totalBalance: sumInBase(state, state.accounts.filter(a => !a.isArchived)),
    portfolioValue,
    goalSavings: roundMoney(state.goals.reduce((sum, goal) => sum + goal.currentAmount, 0)),
    liabilitiesTotal: sumInBase(state, activeDebts(state.liabilities))
  };
}

// Records today's net worth snapshot (idempotent per day). Called once on app
// load via the automation runner so the capital trend reflects real values.
export function recordNetWorthSnapshot(state: LocalState, prices: MarketPrices) {
  const value = computeNetWorthValue(state, prices);
  const date = isoDay(new Date());
  const last = state.netWorthSnapshots?.at(-1);
  if (last?.date !== date || last.value !== value)
    state.netWorthSnapshots = recordSnapshot(state.netWorthSnapshots ?? [], date, value);
  return { recorded: true, value };
}

/**
 * «Можно тратить сегодня» — см. lib/analytics/daily-allowance.ts. Переводы
 * между своими счетами не считаются ни доходом, ни расходом (countingState
 * уже без них), плановые платежи — из того же прогноза, что на экране
 * «Прогноз», чтобы два числа не спорили. К доходам месяца добавляется
 * остаток прошлого.
 */
export function allowancePage(state: LocalState): Allowance {
  const now = new Date();
  const today = isoDay(now);
  const yesterday = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const month = today.slice(0, 7);
  const monthEnd = isoDay(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const sum = (rows: TransactionRow[]) => rows.reduce((total, row) => addBooked(total, row.amount), 0);
  const monthRows = state.transactions.filter((row) => row.date.startsWith(month));
  const expenses = monthRows.filter((row) => row.type === "EXPENSE");
  const finance = financeInput(state, true);
  const previous = finance.monthlyCashflow.slice(0, -1).filter((item) => item.income > 0);
  // Сегодняшний день — тоже «впереди»: прогноз ставит на сегодня и платёж с
  // таким сроком, и просроченный, но не подтверждённый (CashflowForecastService
  // кладёт его сегодняшним числом). Деньги со счёта ещё не ушли, в «потрачено»
  // их нет, и при `> today` аренда пропадала из бюджета целиком.
  const upcoming = forecastPage(state)
    .events.filter(
      (event) =>
        event.type === "EXPENSE" &&
        event.date.slice(0, 10) >= today &&
        event.date.slice(0, 10) <= monthEnd
    )
    .reduce((total, event) => total + event.amount, 0);
  // Операции месяца, записанные вперёд, считаются в обе стороны одинаково.
  // Формула на экране — «доходы месяца − плановые платежи − потрачено»:
  // доход, записанный на 25-е, — доход этого месяца, и он в бюджете был. А
  // расход на 25-е не попадал никуда — ни в «потрачено» (только до сегодня),
  // ни в «впереди» (только прогноз): 12-го при доходе 100 000 аренда 30 000,
  // записанная на 25-е, оставляла бюджет 100 000. Такой расход — тот же
  // плановый платёж до конца месяца, ему место в «впереди».
  const aheadThisMonth = sum(expenses.filter((row) => row.date.slice(0, 10) > today));
  // Остаток с прошлого месяца — по тем же правилам, что этот: те же строки
  // (переводы уже убраны, суммы уже в основной валюте), платежи по долгам —
  // такой же расход, как здесь. Только прошлый календарный месяц, без цепочки
  // до начала истории: что было раньше, уже вошло в его собственный остаток
  // или ушло. Со знаком: перерасход прошлого месяца уменьшает этот.
  const previousMonth = monthKeyOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const previousRows = state.transactions.filter((row) => row.date.startsWith(previousMonth));
  return computeDailyAllowance({
    today,
    income: sum(monthRows.filter((row) => row.type === "INCOME")),
    averageIncome: previous.length
      ? previous.reduce((total, item) => total + item.income, 0) / previous.length
      : 0,
    carryOver:
      sum(previousRows.filter((row) => row.type === "INCOME")) -
      sum(previousRows.filter((row) => row.type === "EXPENSE")),
    upcoming: upcoming + aheadThisMonth,
    spentBeforeToday: sum(expenses.filter((row) => row.date.slice(0, 10) < today)),
    spentToday: sum(expenses.filter((row) => row.date.slice(0, 10) === today)),
    spentYesterday: sum(
      (now.getDate() === 1 ? previousRows : expenses).filter(
        (row) => row.type === "EXPENSE" && row.date.slice(0, 10) === yesterday
      )
    )
  });
}

export async function dashboardPage(state: LocalState, hasEntries = state.transactions.length > 0): Promise<DashboardData> {
  // Every figure on this screen is expressed in the app's currency, so the
  // sign printed beside it is that one — not the rouble the module-level
  // constant assumes.
  const currency = state.currency;
  const finance = financeInput(state, true);
  const parts = capitalParts(state, await portfolioValueOf(state));
  const { totalBalance, portfolioValue, goalSavings, liabilitiesTotal } = parts;
  const netWorth = computeNetWorth(parts);
  const netWorthTrend = buildNetWorthTrend({
    currentNetWorth: netWorth,
    snapshots: [...(state.netWorthSnapshots ?? [])],
    transactions: state.transactions,
    locale: getClientLocale()
  });
  const savingsBalance = sumInBase(
    state,
    // Archived accounts are outside capital, so they cannot back the
    // emergency fund either — the two figures have to agree.
    state.accounts.filter((account) => account.type === "SAVINGS" && !account.isArchived)
  );
  const averageMonthlyExpense = reserveAverage(finance.monthlyCashflow);
  const emergencyFund = buildEmergencyFund({
    savingsBalance,
    averageMonthlyExpense,
    targetMonths: state.emergencyFundMonthsTarget
  });
  const recommendationService = new FinanceRecommendationService();
  const locale = getClientLocale();
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  return {
    source: "database",
    currency: state.currency,
    hasAccounts: state.accounts.some((account) => !account.isArchived),
    hasEntries,
    metrics: [
      {
        key: "totalBalance",
        title: t("svc.metric.totalBalance"),
        value: formatCurrency(totalBalance, currency),
        detail: t("svc.metric.totalBalance.detail")
      },
      {
        key: "monthIncome",
        title: t("svc.metric.monthIncome"),
        value: formatCurrency(finance.currentMonthIncome, currency),
        detail: t("svc.metric.month.detail"),
        tone: "success",
        spark: finance.monthlyCashflow.map((month) => month.income)
      },
      {
        key: "monthExpense",
        title: t("svc.metric.monthExpense"),
        value: formatCurrency(finance.currentMonthExpense, currency),
        detail: t("svc.metric.month.detail"),
        tone: "warning",
        spark: finance.monthlyCashflow.map((month) => month.expense)
      },
      {
        key: "freeCash",
        title: t("svc.metric.freeCash"),
        value: formatCurrency(finance.freeCashflow, currency),
        detail: t("svc.metric.freeCash.detail"),
        tone: finance.freeCashflow >= 0 ? "success" : "danger"
      }
    ],
    // Both halves are totalled the same way, from the operations themselves.
    // Spending used to be read off the budget rows, which walk the category
    // list: anything filed under a category the list no longer holds was
    // missing from the ring, and the ring came out in the order the categories
    // happen to be stored in rather than largest first.
    categoryExpenses: categoryBreakdown(state.transactions, {
      type: "EXPENSE",
      month: monthKeyOf(new Date()),
      colorOf: (categoryId) => state.categories.find((item) => item.id === categoryId)?.color
    }),
    // Where the money came from, alongside where it went.
    categoryIncome: categoryBreakdown(state.transactions, {
      type: "INCOME",
      month: monthKeyOf(new Date()),
      colorOf: (categoryId) => state.categories.find((item) => item.id === categoryId)?.color
    }),
    monthlyCashflow: finance.monthlyCashflow,
    recommendations: recommendationService.build(finance, locale),
    health: recommendationService.healthScore(finance, locale),
    netWorth,
    liabilitiesTotal,
    netWorthBreakdown: buildNetWorthBreakdown({
      totalBalance,
      portfolioValue,
      goalSavings,
      liabilitiesTotal
    }),
    netWorthTrend,
    emergencyFund
  };
}

// `includeTransfers` decides whether moving money between the owner's own
// accounts counts as income and spending. It normally does not: the pair of
// rows a transfer writes made "Переводы" the largest category on both sides
// at once, which says nothing about what was earned or spent.
export function analyticsPage(state: LocalState, includeTransfers = false): AnalyticsData {
  const transactions = countableRows(state.transactions, includeTransfers);
  const now = new Date();
  const dates = Array.from({ length: 6 }, (_, index) =>
    new Date(now.getFullYear(), now.getMonth() - 5 + index, 1));
  const keys = dates.map(date => monthKeyOf(date));
  const firstKey = keys[0];
  const lastKey = keys[keys.length - 1];
  const labels = new Intl.DateTimeFormat(intlLocale(getClientLocale()), { month: "short" });
  const catTotals = new Map<
    string,
    { categoryId: string; category: string; color: string; total: number }
  >();
  let totalExpense = 0;
  const totals = monthlyTotals(transactions, keys, row => {
    const { id, label, color } = row.category;
    const existing = catTotals.get(id) ?? { categoryId: id, category: label, color, total: 0 };
    existing.total = addBooked(existing.total, row.amount);
    totalExpense = addBooked(totalExpense, row.amount);
    catTotals.set(id, existing);
  });
  const monthlyCashflow = totals.map(({ income, expense }, index) => {
    const savings = roundMoney(income - expense);
    const savingsRate = income > 0 ? Math.round((savings / income) * 1000) / 10 : 0;
    return { month: labels.format(dates[index]), income, expense, savings, savingsRate };
  });

  const nonZero = monthlyCashflow.filter((m) => m.income > 0 || m.expense > 0).length || 1;
  const avgMonthlyIncome = roundMoney(
    monthlyCashflow.reduce((sum, m) => sum + m.income, 0) / nonZero
  );
  const avgMonthlyExpense = roundMoney(
    monthlyCashflow.reduce((sum, m) => sum + m.expense, 0) / nonZero
  );
  // Averaged over the months that HAVE something in them, exactly like income
  // and expense above. Dividing by six regardless meant two active months at
  // 30% were reported as 10% — a number the owner reads next to a 51% figure
  // computed the honest way, and the two never agreed.
  const avgSavingsRate =
    Math.round((monthlyCashflow.reduce((sum, m) => sum + m.savingsRate, 0) / nonZero) * 10) / 10;

  // The guarded pick: with nothing to compare, a plain sort is stable and
  // would name the first month of the window as "the best" (and the same one
  // as the worst) on a profile that has no data at all.
  const { best: bestMonth, worst: worstMonth } = pickBestWorstMonth(monthlyCashflow);

  // Every category, largest first. Keeping only the six biggest here meant the
  // ring on the operations screen added up to less than the month it claimed
  // to show — «всего 102 079 ₽» beside a spend of 111 234 ₽, the difference
  // being the eight categories that were never drawn. Screens that want a
  // short list cut it themselves and say what the rest is.
  const topExpenseCategories = [...catTotals.values()]
    .sort((a, b) => b.total - a.total)
    .map((item) => ({
      ...item,
      total: roundMoney(item.total),
      share: totalExpense > 0 ? Math.round((item.total / totalExpense) * 1000) / 10 : 0
    }));
  const derived = buildAnalyticsDerived(monthlyCashflow, topExpenseCategories, getClientLocale());
  // Income has no budgets to read totals off, so it is ranked straight from
  // the operations over the same six months.
  const topIncomeCategories = topCategories(transactions, {
    type: "INCOME",
    since: `${firstKey}-01`,
    until: monthKeyOf(new Date(now.getFullYear(), now.getMonth() + 1, 1)),
    colorOf: (categoryId) => state.categories.find((item) => item.id === categoryId)?.color
  });

  const [lastYear, lastMonth] = lastKey.split("-").map(Number);
  return {
    source: "database",
    currency: state.currency,
    // The exact window everything above was taken over, so a legend row can
    // open the ledger on the same six months rather than on all of history.
    from: `${firstKey}-01`,
    to: formatInputDate(new Date(lastYear, lastMonth, 0)),
    monthlyCashflow,
    topExpenseCategories,
    topIncomeCategories,
    avgMonthlyIncome,
    avgMonthlyExpense,
    avgSavingsRate,
    bestMonth,
    worstMonth,
    expenseChangePct: derived.expenseChangePct,
    savingsRateTrend: derived.savingsRateTrend,
    insights: derived.insights
  };
}

// A new ledger has no observations for the empty months before it started.
// A recorded month with income and no expense still belongs in the average.
function reserveAverage(months: Array<{ income: number; expense: number }>) {
  const active = months.filter(month => month.income > 0 || month.expense > 0);
  return active.reduce((sum, month) => sum + month.expense, 0) / Math.max(active.length, 1);
}

/**
 * The three-month picture the health score, recommendations and the emergency
 * fund are built from.
 *
 * `alreadyFiltered` is the dashboard, which hands over a state whose transfers
 * were already dealt with according to the reader's choice. Everyone else gets
 * them removed here: a transfer between your own accounts is not income and
 * not spending, and counting it diluted the savings rate — so the budgets
 * screen and the home screen disagreed about the same three months.
 */
export function financeInput(state: LocalState, alreadyFiltered = false) {
  const rows = alreadyFiltered ? state.transactions : countableRows(state.transactions, false);
  const now = new Date();
  const monthKey = (offset: number) =>
    monthKeyOf(new Date(now.getFullYear(), now.getMonth() + offset, 1));
  const currentKey = monthKey(0);
  const categories = new Map(state.categories.map(category => [category.id, category]));
  let softExpense = 0;
  let essentialExpense = 0;
  const monthlyCashflow = monthlyTotals(rows, [monthKey(-2), monthKey(-1), currentKey], (row, key) => {
    if (key !== currentKey) return;
    const category = categories.get(row.category.id);
    if (isDiscretionaryCategory(category)) softExpense = addBooked(softExpense, row.amount);
    if (category?.isEssential) essentialExpense = addBooked(essentialExpense, row.amount);
  });
  const currentMonth = monthlyCashflow[monthlyCashflow.length - 1];
  const averageExpense = reserveAverage(monthlyCashflow);
  const emergencyFund = sumInBase(
    state,
    // Archived accounts are outside capital, so they cannot back the reserve
    // either — the health score and the dashboard card have to agree on what
    // the cushion is.
    state.accounts.filter((account) => account.type === "SAVINGS" && !account.isArchived)
  );
  const freeCashflow = roundMoney(currentMonth.income - currentMonth.expense);
  return {
    budgets: budgetRows(state).map((budget) => ({
      ...budget,
      isSubscription: categories.get(budget.categoryId)?.isSubscription
    })),
    monthlyCashflow,
    currentMonthIncome: currentMonth.income,
    currentMonthExpense: currentMonth.expense,
    freeCashflow,
    savingsRate: currentMonth.income > 0 ? percent(freeCashflow, currentMonth.income) : 0,
    emergencyFundMonths: averageExpense > 0
      ? emergencyFund / averageExpense
      : emergencyFund > 0 ? state.emergencyFundMonthsTarget : 0,
    emergencyFundTargetMonths: state.emergencyFundMonthsTarget,
    essentialExpenseShare:
      currentMonth.income > 0 ? percent(essentialExpense, currentMonth.income) : 0,
    subscriptionAndEntertainmentShare:
      currentMonth.expense > 0 ? percent(softExpense, currentMonth.expense) : 0,
    // A debt is kept in its own currency; the income it is compared against is
    // in the app's.
    monthlyDebtPayments: sumInBase(
      state,
      activeDebts(state.liabilities).map((item) => ({
        balance: paymentAmount(item),
        currency: item.currency
      }))
    ),
    goals: goalsPage(state).goals.map((goal) => ({
      title: goal.title,
      progress: goal.progress,
      monthlyContribution: goal.monthlyContribution
    }))
  };
}

/**
 * Числа для «Что если» (lib/whatif). Средние — по трём ПОЛНЫМ прошлым
 * месяцам: текущий не кончился, и с ним расход выходил бы меньше настоящего,
 * а покупка — безопаснее, чем она есть. Нет полных месяцев — берём что есть.
 */
export function whatIfBase(state: LocalState): WhatIfBase {
  const rows = countableRows(state.transactions, false);
  const open = state.accounts.filter(a => !a.isArchived && liquidAccountTypes.has(a.type));
  const accounts = new Set(open.map(a => a.id));
  const recurring = state.recurringTransactions.filter(row =>
    row.isActive && row.type === "EXPENSE" && accounts.has(row.account.id));
  const scheduled = new Set(recurring.map(row => row.id));
  // Платежи по долгам с минимальным платежом идут ниже отдельной строкой.
  // Долг без него (кредитка, закрытый) платежом в месяц не считается — его
  // платежи остаются обычным расходом, иначе они пропали бы вовсе.
  const scheduledDebts = new Set(
    state.liabilities
      .filter((item) => item.minPayment > 0)
      .map((item) => item.id)
  );
  const now = new Date();
  const keyOf = (offset: number) =>
    monthKeyOf(new Date(now.getFullYear(), now.getMonth() + offset, 1));
  const sums = (keys: string[]) => {
    let income = 0;
    let expense = 0;
    for (const row of rows) {
      if (!keys.some((key) => row.date.startsWith(key))) continue;
      // Posted regular expenses have already changed cash. Reserve their
      // next actual due dates instead of adding another historical average.
      if (row.recurringId && scheduled.has(row.recurringId)) continue;
      if (row.type === "INCOME") income = addBooked(income, row.amount);
      // Платёж по долгу — тоже расход, но платежи по долгам идут ниже
      // отдельной строкой (debtPayments): посчитать их и тут значило бы
      // вычесть дважды и напугать человека несуществующей дырой.
      else if (row.type === "EXPENSE" && !(row.liabilityId && scheduledDebts.has(row.liabilityId)))
        expense = addBooked(expense, row.amount);
    }
    return { income, expense };
  };
  const full = [-3, -2, -1]
    .map(keyOf)
    .filter((key) => rows.some((row) => row.date.startsWith(key)));
  const keys = full.length > 0 ? full : [keyOf(0)];
  const total = sums(keys);
  const rates = ratesOf(state);
  const debtSchedule = paymentSteps(
    activeDebts(state.liabilities).filter(item => item.balance > 0 && item.minPayment > 0)
      .map(item => instalment(item, state.transactions, now)),
    now, (amount, item) => convert(amount, item.currency, state.currency, rates)
  );
  const regular = Array<number>(13).fill(0);
  if (recurring.length) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(now.getFullYear(), now.getMonth() + 13, 0);
    const events = new CashflowForecastService().recurringEvents(recurring, today, end);
    const offsets = new Map(regular.map((_, i) => [keyOf(i), i]));
    for (const event of events) {
      const i = offsets.get(event.date.slice(0, 7));
      if (i !== undefined) regular[i] = addBooked(regular[i], event.amount);
    }
  }
  const average = roundMoney(total.expense / keys.length);
  return {
    currency: state.currency,
    liquid: sumInBase(
      state,
      open.filter((account) => account.type === "CASH" || account.type === "DEBIT_CARD")
    ),
    savings: sumInBase(
      state,
      open.filter((account) => account.type === "SAVINGS")
    ),
    avgIncome: roundMoney(total.income / keys.length),
    avgExpense: roundMoney(average + regular[0]),
    ...(recurring.length ? {
      expenseSchedule: regular.slice(0, 12).map(value => roundMoney(average + value)),
      ongoingExpense: roundMoney(average + regular.slice(1).reduce((a,b) => a+b, 0) / 12)
    } : {}),
    debtPayments: debtSchedule[0].amount,
    debtSchedule,
    cushionTarget: state.emergencyFundMonthsTarget,
    goals: goalsPage(state)
      .goals.filter((goal) => goal.currentAmount < goal.targetAmount)
      .map((goal) => ({
        id: goal.id,
        title: goal.title,
        target: goal.targetAmount,
        saved: goal.currentAmount,
        monthly: goal.plannedContribution || goal.monthlyContribution
      }))
  };
}
