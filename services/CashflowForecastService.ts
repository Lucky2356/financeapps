import { unpaidForMonth } from "@/lib/debts/auto-pay";
import { debtLabels } from "@/lib/debts/labels";
import { paymentCurrency } from "@/lib/format";
import type { TransactionType } from "@/types/enums";
import { addDays, differenceInCalendarDays, format, isAfter, isBefore, startOfDay } from "date-fns";
import { enUS, ru } from "date-fns/locale";

import { upcomingInterest, type InterestAccrual } from "@/lib/accounts/interest";
import { isSettledDebt } from "@/lib/debts/settled";
import { dayAsLocalDate, storedTransactionDate } from "@/lib/transactions/date";
import { anchorDayOf, RecurringTransactionService } from "@/services/RecurringTransactionService";
import type {
  AccountRow,
  ForecastData,
  ForecastEvent,
  GoalRow,
  LiabilityRow,
  RecurringTransactionRow
} from "@/types/finance";
import { roundMoney } from "@/lib/utils";
import { DEFAULT_LOCALE, translate, type Locale } from "@/lib/i18n/catalog";

export type CashflowForecastInput = {
  source: ForecastData["source"];
  currency: string;
  accounts: AccountRow[];
  /** Original denominations when balances have already been converted. */
  accountCurrencies?: ReadonlyMap<string, string>;
  /** Credits already converted to the base currency after compounding. */
  interestAccruals?: InterestAccrual[];
  recurringTransactions: RecurringTransactionRow[];
  goals: GoalRow[];
  /** Scheduled debt payments, including those entered manually. */
  liabilities?: LiabilityRow[];
  /** Convert only after calculating each instalment in the debt currency. */
  convertInstalment?: (amount: number, currency: string) => number;
  horizonDays?: number;
  today?: Date;
};

export const liquidAccountTypes = new Set(["CASH", "DEBIT_CARD", "SAVINGS"]);

export class CashflowForecastService {
  private readonly recurring = new RecurringTransactionService();

  build(input: CashflowForecastInput, locale: Locale = DEFAULT_LOCALE): ForecastData {
    const dfLocale = locale === "en" ? enUS : ru;
    const today = startOfDay(input.today ?? new Date());
    const horizonDays = input.horizonDays ?? 90;
    const horizon = addDays(today, horizonDays);
    const startingBalance = roundMoney(
      input.accounts
        .filter((account) => liquidAccountTypes.has(account.type))
        .reduce((sum, account) => sum + account.balance, 0)
    );
    // Savings interest is planned income exactly like a recurring salary: it
    // arrives on a known date for a known amount, so leaving it out of the
    // forecast understates every horizon balance.
    const excluded = new Set(input.accounts.filter(a => !liquidAccountTypes.has(a.type)).map(a => a.id));
    const allEvents = [
      ...this.recurringEvents(input.recurringTransactions, today, horizon),
      ...this.buildInterestEvents(input.accounts, today, horizonDays, locale, input.interestAccruals),
      ...this.buildDebtEvents(input.liabilities ?? [], input.accounts, today, horizon, locale, input.convertInstalment)
    ].sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime());
    const events = allEvents.filter(e => !e.accountId || !excluded.has(e.accountId));
    const overdueIncome = input.recurringTransactions.filter(row => row.isActive &&
      row.type === "INCOME" && !excluded.has(row.account.id) &&
      isBefore(startOfDay(dayAsLocalDate(row.nextDate)), today));
    const currencies = input.accountCurrencies ?? new Map(input.accounts.map(row => [row.id, row.currency]));
    for (const event of allEvents) {
      if (event.accountId) event.accountCurrency = currencies.get(event.accountId);
    }
    const points = this.buildPoints(startingBalance, events, today, horizonDays, dfLocale);
    const plannedIncome30d = this.sumEvents(events, "INCOME", 30, today);
    const plannedExpense30d = this.sumEvents(events, "EXPENSE", 30, today);
    const plannedIncome90d = this.sumEvents(events, "INCOME", 90, today);
    const plannedExpense90d = this.sumEvents(events, "EXPENSE", 90, today);
    // Compute the horizon balances from the exact 30/90-day event sums rather
    // than the 7-day chart points (which would otherwise land on day 35/91).
    const forecast30dBalance = roundMoney(startingBalance + plannedIncome30d - plannedExpense30d);
    const forecast90dBalance = roundMoney(startingBalance + plannedIncome90d - plannedExpense90d);

    return {
      source: input.source,
      currency: input.currency,
      startingBalance,
      forecast30dBalance,
      forecast90dBalance,
      plannedIncome30d,
      plannedExpense30d,
      plannedIncome90d,
      plannedExpense90d,
      points,
      upcomingEvents: events.slice(0, 12),
      reminderEvents: allEvents.filter(event => event.type === "EXPENSE" &&
        differenceInCalendarDays(dayAsLocalDate(event.date), today) <= 30),
      events,
      warnings: this.buildWarnings(
        {
          currency: input.currency,
          startingBalance,
          forecast30dBalance,
          forecast90dBalance,
          plannedIncome30d,
          plannedExpense30d,
          plannedIncome90d,
          plannedExpense90d,
          goals: input.goals,
          overdueIncome,
          events,
          today
        },
        locale,
        dfLocale
      )
    };
  }

  recurringEvents(
    recurringTransactions: RecurringTransactionRow[],
    today: Date,
    horizon: Date
  ): ForecastEvent[] {
    const events: ForecastEvent[] = [];

    for (const item of recurringTransactions) {
      if (!item.isActive) continue;

      const anchorDay = anchorDayOf(item);
      let cursor = startOfDay(dayAsLocalDate(item.nextDate));
      // Срок прошёл, а платёж не подтверждён (автозапись выключена — так по
      // умолчанию): деньги со счёта ещё не ушли, но и в прогноз он больше не
      // попадал. Аренда, просроченная на день, пропадала из «Можно тратить» и
      // «До зарплаты» — сумма на сегодня вырастала на всю аренду. Теперь она
      // стоит сегодняшним днём, одна на шаблон: сколько раз её пропустили, тут
      // не угадать — может, оплатили и записали руками.
      if (item.type === "EXPENSE" && isBefore(cursor, today)) {
        events.push({
          id: `${item.id}-overdue`,
          date: storedTransactionDate(today),
          title: item.description || item.category.label,
          amount: item.amount,
          type: item.type,
          category: item.category.label,
          accountId: item.account.id,
          account: item.account.label
        });
      }
      while (isBefore(cursor, today)) {
        cursor = this.recurring.getNextDate(cursor, item.frequency, anchorDay);
      }

      while (!isAfter(cursor, horizon)) {
        events.push({
          id: `${item.id}-${format(cursor, "yyyy-MM-dd")}`,
          // День как UTC-полночь — как у операций и процентов. Местная полночь
          // к востоку от Гринвича сериализуется во вчерашний день, и календарь,
          // читающий день из строки, клал зарплату на 5-е в клетку 4-го.
          date: storedTransactionDate(cursor),
          title: item.description || item.category.label,
          amount: item.amount,
          type: item.type,
          category: item.category.label,
          accountId: item.account.id,
          account: item.account.label
        });
        cursor = this.recurring.getNextDate(cursor, item.frequency, anchorDay);
      }
    }

    return events;
  }

  // Interest credited by savings accounts inside the horizon, as income events.
  private buildInterestEvents(
    accounts: AccountRow[],
    today: Date,
    horizonDays: number,
    locale: Locale,
    accruals?: InterestAccrual[]
  ): ForecastEvent[] {
    const title = translate(locale, "forecast.interestEvent");
    const schedule = accruals?.filter((item) => item.daysUntil <= horizonDays)
      ?? upcomingInterest(accounts, today, horizonDays);
    return schedule.map((accrual) => ({
      id: `interest-${accrual.accountId}-${accrual.date.slice(0, 10)}`,
      date: accrual.date,
      title,
      amount: accrual.amount,
      type: "INCOME" as TransactionType,
      category: title,
      accountId: accrual.accountId,
      account: accrual.accountName
    }));
  }

  /** Forecasting a payment never posts it to an account. */
  private buildDebtEvents(
    liabilities: LiabilityRow[],
    accounts: AccountRow[],
    today: Date,
    horizon: Date,
    locale: Locale,
    convertInstalment?: CashflowForecastInput["convertInstalment"]
  ): ForecastEvent[] {
    const title = translate(locale, "forecast.debtEvent");
    const names = new Map(accounts.map((account) => [account.id, account.name]));
    const events: ForecastEvent[] = [];

    for (const liability of liabilities) {
      if (!liability.dueDay || !(liability.minPayment > 0) || isSettledDebt(liability)) continue;

      // What is still owed caps the payments: a debt with two payments left
      // does not keep taking money for the rest of the horizon.
      let outstanding = liability.balance;
      for (let month = 0; month <= 12 && outstanding > 0; month += 1) {
        const candidate = new Date(today.getFullYear(), today.getMonth() + month, 1);
        // A 31st due day on a 30-day month lands on the last day of it.
        const lastDay = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
        const due = new Date(
          candidate.getFullYear(),
          candidate.getMonth(),
          Math.min(liability.dueDay, lastDay)
        );
        // A payment still due this month remains payable today. The guard
        // below excludes posted payments. No transaction is created here.
        const date = isBefore(due, today) ? today : due;
        if (isAfter(date, horizon)) break;
        // Платёж этого месяца уже внесён (вручную до срока или автоплатежом
        // в сам день срока) — второй раз он деньги не забирает. Раньше
        // «Можно тратить» и «До зарплаты» вычитали его снова: внёс кредит
        // заранее — и на сегодня «перерасход».
        const remaining = unpaidForMonth(liability, format(candidate,"yyyy-MM"),format(today,"yyyy-MM"));
        const amount = roundMoney(Math.min(remaining, outstanding));
        if (amount <= 0) continue;
        outstanding = roundMoney(outstanding - amount);

        events.push({
          id: `debt-${liability.id}-${format(date, "yyyy-MM-dd")}`,
          date: storedTransactionDate(date),
          title: `${title}: ${liability.name}`,
          amount: roundMoney(convertInstalment?.(amount, liability.currency) ?? amount),
          type: "EXPENSE" as TransactionType,
          category: title,
          accountId: liability.paymentAccountId,
          account: names.get(liability.paymentAccountId ?? "") ?? debtLabels(locale).noAccount
        });
      }
    }

    return events;
  }

  // День события здесь и ниже читается как местный день (dayAsLocalDate), а не
  // `new Date(...)`: события хранятся UTC-полночью своего дня, и к западу от
  // Гринвича `new Date("2026-11-15T00:00:00.000Z")` — вечер 14-го. Платёж через
  // 31 день попадал в «30 дней», через 8 — в точку «через неделю», а в
  // предупреждении «уйдёт в минус к …» стояло число на день раньше.
  private buildPoints(
    startingBalance: number,
    events: ForecastEvent[],
    today: Date,
    horizonDays: number,
    dfLocale: typeof ru
  ) {
    const points = [];
    let income = 0;
    let expense = 0;
    let index = 0;
    // События уже отсортированы. Учитываем каждое один раз, включая последний неполный интервал.
    for (let day = 0; day <= horizonDays; day = Math.min(day + 7, horizonDays)) {
      const date = addDays(today, day);
      while (index < events.length && dayAsLocalDate(events[index].date) <= date) {
        const event = events[index++];
        if (event.type === "INCOME") income += event.amount;
        if (event.type === "EXPENSE") expense += event.amount;
      }
      points.push({
        date: storedTransactionDate(date),
        label: format(date, "d MMM", { locale: dfLocale }),
        balance: roundMoney(startingBalance + income - expense),
        income: roundMoney(income),
        expense: roundMoney(expense)
      });
      if (day === horizonDays) break;
    }
    return points;
  }

  private sumEvents(events: ForecastEvent[], type: TransactionType, days: number, today: Date) {
    return roundMoney(
      events
        .filter(
          (event) =>
            event.type === type &&
            differenceInCalendarDays(dayAsLocalDate(event.date), today) <= days
        )
        .reduce((sum, event) => sum + event.amount, 0)
    );
  }

  private buildWarnings(
    input: {
      currency: string;
      startingBalance: number;
      forecast30dBalance: number;
      forecast90dBalance: number;
      plannedIncome30d: number;
      plannedExpense30d: number;
      plannedIncome90d: number;
      plannedExpense90d: number;
      goals: GoalRow[];
      overdueIncome: RecurringTransactionRow[];
      events: ForecastEvent[];
      today: Date;
    },
    locale: Locale,
    dfLocale: typeof ru
  ) {
    const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
    const warnings: ForecastData["warnings"] = [];
    const firstNegativeEvent = input.startingBalance < 0
      ? { date: storedTransactionDate(input.today), balance: input.startingBalance }
      : this.findFirstNegativeBalance(input.startingBalance, input.events);
    const monthlyGoalPressure = input.goals.reduce(
      (sum, goal) => {
        const remaining = Math.max(0, roundMoney(goal.targetAmount - goal.currentAmount));
        return roundMoney(sum + Math.min(remaining, goal.monthlyContribution));
      },
      0
    );
    const net30 = roundMoney(input.plannedIncome30d - input.plannedExpense30d);

    if (firstNegativeEvent) {
      warnings.push({
        id: "negative-balance",
        title: t("svc.fc.negBalance.title") + " · " + format(dayAsLocalDate(firstNegativeEvent.date), "d MMMM", { locale: dfLocale }),
        description: t("svc.fc.negBalance.desc", {
          date: format(dayAsLocalDate(firstNegativeEvent.date), "d MMMM", { locale: dfLocale })
        }) + " " + debtLabels(locale).shortage + " " + paymentCurrency(-firstNegativeEvent.balance, input.currency) + ".",
        severity: "CRITICAL"
      });
    }

    // Only meaningful while there is a balance to fall from: below zero the
    // threshold flips, and −100 000 improving to −50 000 tripped the warning.
    if (input.startingBalance > 0 && input.forecast30dBalance < input.startingBalance * 0.15) {
      warnings.push({
        id: "low-30d-balance",
        title: t("svc.fc.low30.title"),
        description: t("svc.fc.low30.desc"),
        severity: "WARNING"
      });
    }

    if (monthlyGoalPressure > Math.max(net30, 0) && monthlyGoalPressure > 0) {
      warnings.push({
        id: "goal-pressure",
        title: t("svc.fc.goalPressure.title"),
        description: t("svc.fc.goalPressure.desc"),
        severity: "WARNING"
      });
    }

    if (input.plannedExpense90d > input.plannedIncome90d) {
      warnings.push({
        id: "negative-90d-flow",
        title: t("svc.fc.neg90.title"),
        description: t("svc.fc.neg90.desc"),
        severity: "WARNING"
      });
    }

    if (input.overdueIncome.length) {
      const amount = input.overdueIncome.reduce((sum, item) => roundMoney(sum + item.amount), 0);
      warnings.push({
        id: "overdue-income",
        title: locale === "en" ? "Unconfirmed income" : "Неподтверждённые доходы",
        description: (locale === "en"
          ? "Past due and excluded from the forecast until recorded"
          : "Срок прошёл. До подтверждения в прогноз не включено") +
          " · " + paymentCurrency(amount, input.currency),
        severity: "WARNING"
      });
    }

    if (warnings.length === 0) {
      warnings.push({
        id: "stable-forecast",
        title: t("svc.fc.stable.title"),
        description: t("svc.fc.stable.desc"),
        severity: "INFO"
      });
    }

    return warnings;
  }

  private findFirstNegativeBalance(startingBalance: number, events: ForecastEvent[]) {
    let balance = startingBalance;

    for (const event of events) {
      if (event.type === "INCOME") balance = roundMoney(balance + event.amount);
      if (event.type === "EXPENSE") balance = roundMoney(balance - event.amount);
      if (balance < 0) return { date: event.date, balance };
    }

    return null;
  }
}
