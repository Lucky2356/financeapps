import type {
  AssetKind,
  RecommendationSeverity,
  RecurrenceFrequency,
  SecurityRisk,
  TransactionType
} from "@/types/enums";

export type DataSource = "database" | "demo-fallback";

export type MetricCard = {
  /** Stable identifier for matching a metric regardless of display language. */
  key?: string;
  title: string;
  value: string;
  detail: string;
  tone?: "default" | "success" | "warning" | "danger";
  trend?: { value: number; label: string };
  /** Optional recent series (e.g. monthly income/expense) for an inline sparkline. */
  spark?: number[];
};

export type CategoryRow = {
  paymentDebts?: { id: string; name: string }[];
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  color: string;
  /** lucide name from lib/categories/icons.ts; absent means the plain dot. */
  icon?: string;
  isEssential: boolean;
  isSubscription: boolean;
  /** Одна из тех, с которыми приложение ставится: удалить нельзя, изменить можно. */
  isStandard: boolean;
  transactionCount: number;
};

export type ChartDatum = {
  name: string;
  value: number;
  fill?: string;
  /**
   * Set where the datum stands for a category — the ring on the dashboard is
   * clickable, and the label alone cannot be filtered on: two categories may
   * share a name (one on each side of the ledger), and renaming one would
   * silently change what the click asks for.
   */
  categoryId?: string;
};

export type MonthlyCashflowDatum = {
  month: string;
  income: number;
  expense: number;
};

export type RecommendationView = {
  id: string;
  title: string;
  description: string;
  severity: RecommendationSeverity;
};

export type HealthFactor = {
  label: string;
  /** Points deducted from the 100-point score by this factor (0 when healthy). */
  deduction: number;
  /** True when this factor currently costs points. */
  applied: boolean;
};

export type HealthScore = {
  score: number;
  summary: string;
  /** True when there is nothing to assess yet — show a dash, not a perfect 100. */
  noData?: boolean;
  checks: Array<{
    label: string;
    value: string;
    status: "good" | "warning" | "critical";
  }>;
  /** Per-factor point deductions, explaining how the score was reached. */
  factors: HealthFactor[];
};

export type NetWorthPoint = {
  month: string;
  value: number;
};

export type DashboardData = {
  hasAccounts?: boolean;
  hasEntries?: boolean;
  source: DataSource;
  currency: string;
  metrics: MetricCard[];
  categoryExpenses: ChartDatum[];
  /** Where this month's money came from, mirroring categoryExpenses. */
  categoryIncome: ChartDatum[];
  monthlyCashflow: MonthlyCashflowDatum[];
  recommendations: RecommendationView[];
  health: HealthScore;
  netWorth: number;
  /** Total outstanding liabilities subtracted from assets to get net worth. */
  liabilitiesTotal: number;
  /** Net worth split into its components (assets minus debts). */
  netWorthBreakdown: NetWorthBreakdown;
  netWorthTrend: NetWorthPoint[];
  emergencyFund: EmergencyFundStatus;
};

export type NetWorthBreakdown = {
  /** Liquid account balances. */
  liquid: number;
  /** Market value of the investment portfolio. */
  portfolio: number;
  /** Money set aside in savings goals. */
  goals: number;
  /** Outstanding debts (positive number, subtracted from assets). */
  debts: number;
};

export type EmergencyFundStatus = {
  amount: number; // current reserve (liquid savings)
  months: number; // how many months of average expense it covers
  targetMonths: number;
  targetAmount: number; // targetMonths × average monthly expense
  progress: number; // 0..100
};

export type ForecastPoint = {
  date: string;
  label: string;
  balance: number;
  income: number;
  expense: number;
};

export type ForecastEvent = {
  accountId?: string;
  accountCurrency?: string;
  id: string;
  date: string;
  title: string;
  amount: number;
  type: TransactionType;
  category: string;
  account: string;
};

export type ForecastWarning = {
  id: string;
  title: string;
  description: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
};

export type ForecastData = {
  source: DataSource;
  currency: string;
  startingBalance: number;
  forecast30dBalance: number;
  forecast90dBalance: number;
  plannedIncome30d: number;
  plannedExpense30d: number;
  plannedIncome90d: number;
  plannedExpense90d: number;
  points: ForecastPoint[];
  upcomingEvents: ForecastEvent[];
  /** Latest payment schedule for Android, not capped by the overview UI. */
  reminderEvents?: ForecastEvent[];
  // Full set of planned events across the horizon (used by the calendar so it
  // matches the totals; upcomingEvents is the short "ближайшие" list).
  events: ForecastEvent[];
  warnings: ForecastWarning[];
};

export type Option = {
  id: string;
  label: string;
};

export type TransactionRow = {
  updatedAt?: string;
  /** Includes archived accounts which are absent from the account picker. */
  accountCurrency?: string;
  /** Derived on read from a sale's transactionId. Never inferred from free text. */
  investmentSale?: boolean;
  /** Current account valuation used only to rewind foreign balances. */
  accountValuation?: number;
  original?: { amount: number; currency: string; rate: number };
  transferRate?: number;
  id: string;
  amount: number;
  type: TransactionType;
  date: string;
  description: string | null;
  account: Option;
  category: Option & { color: string; icon?: string };
  tags?: string[];
  splitGroupId?: string;
  /** Когда операцию записали (ISO). Порядок операций внутри одного дня. */
  createdAt?: string;
  /**
   * Set on both halves of a transfer between the user's own accounts. Such a
   * pair moves money without earning or spending it, so totals may leave it
   * out — see lib/transactions/transfers.ts.
   */
  transferId?: string;
  /**
   * The debt this payment settles. Such a payment takes money off an account
   * and takes the same amount off what is owed, so net worth does not move —
   * the capital chart leaves it out of its flow reconstruction.
   */
  liabilityId?: string;
  /** Derived for ledger display only. */
  liabilityName?: string;
  /**
   * Платёж записал автоплатёж, а не человек. Удалили такой — значит, месяц
   * оплачен иначе, и автоплатёж его повторять не должен (см. reopenPaidMonth).
   */
  autoPaid?: boolean;
  origin?: "statement" | "reconciliation";
  /**
   * На сколько этот платёж уменьшил долг, в валюте долга. Долг не уходит ниже
   * нуля, и переплата снимает с него только остаток — удаление платежа
   * возвращает долгу ровно эту долю. У старых операций поля нет.
   */
  debtApplied?: number;
  /** Full payment before capping, at its booked exchange rate. */
  debtPaymentAmount?: number;
  /** Есть фото чека: уезжает на другие устройства или лежит только здесь. */
  photo?: "synced" | "device";
  /** Кто из семьи платил — см. lib/family/family.ts. */
  memberId?: string;
  /** Общая трата семьи: делится поровну на всех участников. */
  shared?: boolean;
  /**
   * What `amount` is worth in the base currency, when the account keeps another
   * one. Derived on read and never stored: totals use it, while the row itself
   * still shows the money as it was recorded.
   */
  baseAmount?: number;
};

export type RecurringTransactionRow = {
  updatedAt?: string;
  id: string;
  amount: number;
  /** `amount` in the base currency, when the account keeps another one. */
  baseAmount?: number;
  type: TransactionType;
  frequency: RecurrenceFrequency;
  nextDate: string;
  /**
   * Число месяца, на которое платёж назначен. Хранится отдельно от `nextDate`:
   * после февраля следующая дата 31-го числа — 28-е, и по ней одной уже не
   * узнать, что платёж был на 31-е.
   */
  dayOfMonth?: number;
  description: string | null;
  isActive: boolean;
  daysUntilNext: number;
  isDue: boolean;
  account: Option;
  category: Option & { color: string };
};

export type AccountRow = {
  archivedOn?: string;
  updatedAt?: string;
  id: string;
  name: string;
  type: string;
  balance: number;
  currency: string;
  /**
   * Остаток в основной валюте — только у счёта в другой валюте (как
   * `baseAmount` у операции). Складывать — его: `baseBalance ?? balance`.
   */
  baseBalance?: number;
  /** Annual interest rate in percent (savings accounts). */
  interestRate?: number;
  /** How often that interest is added to the balance. */
  interestCompounding?: "MONTHLY" | "QUARTERLY" | "YEARLY";
  /** Вклад до этой даты (YYYY-MM-DD); нет — счёт без срока. */
  depositEndsOn?: string;
};

export type LiabilityKind = "CREDIT_CARD" | "LOAN" | "MORTGAGE" | "INSTALLMENT" | "OTHER";

export type LiabilityRow = {
  updatedAt?: string;
  id: string;
  name: string;
  kind: LiabilityKind;
  balance: number; // outstanding amount still owed
  originalAmount: number; // original principal (0 if unknown)
  interestRate: number; // annual %, 0 if interest-free
  minPayment: number; // minimum monthly payment
  dueDay?: number; // day of month the payment is due (1–31)
  currency: string;
  // Derived: 0..100 share of the original principal already repaid.
  progress: number;
  /** Post the monthly payment automatically on the due day (desktop). */
  autoPay?: boolean;
  paymentAccountId?: string;
  paymentCategoryId?: string;
  /** Derived for the debt list only. */
  paymentCategoryName?: string;
  /** Derived, in debt currency before conversion for the forecast. */
  remainingDue?: number;
  futureDue?: Record<string, number>;
  /** YYYY-MM of the last posted payment. */
  lastPaidMonth?: string;
  /**
   * ISO date the owner marked the debt as repaid. A settled debt keeps its
   * record for history but stops counting anywhere: not in capital, not in the
   * health score, not in planning and never auto-paid again.
   */
  settledAt?: string;
};

export type BudgetRow = {
  id: string;
  categoryId: string;
  category: string;
  color: string;
  icon?: string;
  /**
   * The month this limit belongs to ("ГГГГ-ММ"). A limit holds from the month it
   * was set in until it is changed; records written before limits had a month
   * carry none and act as the fallback for any month without its own.
   */
  month?: string;
  limitAmount: number;
  spent: number;
  progress: number;
  isExceeded: boolean;
  // Suggested monthly limit derived from average spend in this category.
  suggestedLimit: number;
  // Carry the previous month's unspent remainder into this month's limit.
  rollover: boolean;
  // Amount carried over from the previous month (0 when rollover is off / none).
  rolloverAmount: number;
};

export type GoalRow = {
  updatedAt?: string;
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  progress: number;
  monthlyContribution: number;
  linkedAccountId?: string;
  plannedContribution?: number;
  /** Доли участников семьи, % — см. lib/family/goal-shares.ts. */
  shares?: Record<string, number>;
  /** Кто сколько внёс — только на чтение, если в семье двое и больше. */
  family?: import("@/lib/family/goal-shares").GoalFamily | null;
};

export type WatchlistRow = {
  ticker: string;
  name: string;
  sector: string;
  price: number;
  changeDay: number;
  change30d: number;
  risk: SecurityRisk;
  comment: string;
  /** Exchange lot — the smallest number of shares that can be bought at once. */
  lotSize?: number;
};

/** One purchase of a security — see `lib/investments/lots.ts`. */
export type PurchaseLot = {
  tradeId?: string;
  date: string;
  quantity: number;
  price: number;
};

export type PortfolioRow = {
  ticker: string;
  name: string;
  /** Share, bond, fund or metal. Absent on positions saved before 1.9.0. */
  assetKind?: AssetKind;
  sector: string;
  /**
   * The industry the owner set by hand. The market directory knows the industry
   * of the liquid names only (lib/market/sectors.ts); for anything else — a
   * bond, a fresh listing — this is how a holding gets filed correctly, and it
   * wins over whatever the directory says.
   */
  sectorOverride?: string;
  quantity: number;
  averageBuyPrice: number;
  /** С НКД у облигаций — столько бумага стоит сейчас. */
  currentPrice: number;
  currentValue: number;
  /** По чистой цене: НКД — не прибыль, его платили при покупке. */
  pnl: number;
  share: number;
  risk: SecurityRisk;
  /** НКД на одну облигацию, ₽. Нет — не облигация или биржа недоступна. */
  accruedInterest?: number;
  /**
   * The purchases this position was built from. `quantity` and
   * `averageBuyPrice` above are derived from them. Absent on positions entered
   * before the lots editor existed (and on one-click buys from the picker),
   * which keep only the resulting average.
   */
  lots?: PurchaseLot[];
};

/** One column of the plan/fact grid: a category the money is planned under. */
export type PlanFactColumn = {
  categoryId: string;
  label: string;
  color: string;
  icon?: string;
  kind: "INCOME" | "EXPENSE";
};

/** One cell: what was planned, what happened, the gap between them. */
export type PlanFactCell = {
  plan: number;
  fact: number;
  /**
   * plan − fact, the way a spreadsheet does it: positive means the plan was
   * not used up (good for spending, bad for income), negative means it was
   * overrun. One rule for every cell, so the whole grid reads the same way.
   */
  diff: number;
};

/**
 * A fact-side figure split by which pool of accounts the money passed through.
 *
 * Only the fact side has one. A planned amount is typed against a category and
 * carries no account, so splitting it would mean inventing the half the owner
 * never stated.
 */
export type PlanFactSplit = {
  /** Cash and cards. */
  main: number;
  /** Savings and brokerage accounts, plus what the goals hold. */
  savings: number;
};

/**
 * Одна величина, разложенная по двум группам счетов, — и каждая половина со
 * своим планом, фактом и разницей.
 *
 * Отдельно от PlanFactSplit, где лежат голые числа: там факт, который ни с чем
 * не сравнивают, а здесь обе стороны, которые сравнивают между собой.
 */
export type PlanFactPoolCells = {
  main: PlanFactCell;
  savings: PlanFactCell;
};

/** One month — a row in each of the three bands (plan, fact, difference). */
export type PlanFactMonth = {
  /** "YYYY-MM". */
  month: string;
  /** Money on hand when the month started: cash and cards. */
  opening: PlanFactCell;
  /** What sat on savings and brokerage accounts when the month started. */
  savings: PlanFactCell;
  /** Per category, keyed by `PlanFactColumn.categoryId`. */
  cells: Record<string, PlanFactCell>;
  income: PlanFactCell;
  expense: PlanFactCell;
  /** Fact only: the month's income, by the pool it landed in. */
  incomeBy: PlanFactSplit;
  /** Fact only: the month's spending, by the pool it left. */
  expenseBy: PlanFactSplit;
  /**
   * Итог доходов по двум группам счетов — у каждой свой план, факт и разница.
   *
   * План статьи делится по тому, куда её деньги ходят на самом деле: статья,
   * чьи деньги по истории оседают на сбережениях («Проценты по вкладу»), и
   * планом идёт туда же. Статья без истории — в основные.
   */
  incomePools: PlanFactPoolCells;
  /** То же для расходов. */
  expensePools: PlanFactPoolCells;
  /**
   * Сколько денег переезжает в сбережения за месяц.
   *
   * План — цифра владельца: сколько он собирается отложить. Факт — сколько
   * переехало на самом деле, выведенное из остатков: конец − начало, минус то,
   * что пришло на сбережения доходом, плюс то, что с них потратили. Остаток и
   * есть переводы — в том числе пополнения целей.
   *
   * Без этой строки план не делился на две группы вовсе: у статьи нет счёта, и
   * сказать, какая часть задуманного осядет на вкладе, было нечем.
   */
  toSavings: PlanFactCell;
  /**
   * Чем месяц кончился, по каждой группе счетов.
   *
   * Факт берётся из остатков, а не складывается заново из доходов и расходов:
   * перевод между группами двигает обе половины, не будучи ни доходом, ни
   * расходом ни для одной. План складывается — но с учётом отложенного:
   * основные = остаток + доходы − расходы − отложенное, сбережения = остаток +
   * отложенное.
   */
  resultBy: PlanFactPoolCells;
  /** opening + savings + income − expense. */
  result: PlanFactCell;
  /** The owner's note against the plan band. */
  note: string;
  /** The note against the fact band — what actually happened that month. */
  factNote: string;
};

export type PlanFactPageData = {
  source: DataSource;
  currency: string;
  /** Grid columns: income categories first, then spending. */
  columns: PlanFactColumn[];
  /** Grid rows, newest month first. */
  months: PlanFactMonth[];
  /** Счета группы «Сбережения»; остальные — основные. Для расшифровки итогов. */
  savingsAccountIds: string[];
  /**
   * Переводы между основными счетами и сбережениями. В доходы и расходы они
   * не входят никогда — для них столбец «В сбережения».
   */
  crossPoolTransfers: string[];
};

export type InvestmentData = {
  purchaseDebits?: Array<{
    id: string; ticker: string; date: string; accountId: string; accountName: string;
    amount: number; reversedOn?: string;
  }>;
  source: DataSource;
  rubPerUnit?: number;
  currency: string;
  riskProfile: string;
  securities: WatchlistRow[];
  watchlist: WatchlistRow[];
  portfolio: PortfolioRow[];
  structure: ChartDatum[];
  sectorStructure: ChartDatum[];
  /** Share of the portfolio by kind of asset (shares, bonds, funds, metal). */
  assetStructure: ChartDatum[];
  risks: RecommendationView[];
  education: RecommendationView[];
  /** Весь доход от вложений: бумажный + с продаж + выплаты. */
  totals?: {
    invested: number;
    unrealized: number;
    realized: number;
    dividends: number;
    dividends12m: number;
    total: number;
  };
  /** Снимки по дням: стоимость и вложенное (lib/investments/snapshots.ts). */
  history?: Array<{ date: string; value: number; invested: number }>;
};

// A realized investment event (desktop tax ledger): a sale or a dividend.
export type RealizedInvestmentEvent = {
  id: string;
  type: "SELL" | "DIVIDEND";
  ticker: string;
  name: string;
  date: string;
  quantity: number;
  sellPrice: number;
  buyPrice: number;
  amount: number;
  grossAmount?: number;
  payoutDate?: string;
  fee: number;
  currency: string;
  /**
   * What recording this sale took out of the portfolio, kept so that deleting
   * it puts the same thing back: the lots it drained, the average the position
   * had before, the whole row when the sale emptied it, and the income row the
   * proceeds were posted as. Written by the app, never by the form.
   */
  soldFrom?: {
    automaticCost?: boolean;
    averageBuyPrice: number;
    lots?: PurchaseLot[];
    position?: PortfolioRow;
    transactionId?: string;
    /** Бумаги не было в портфеле: отмена продажи снимает только деньги. */
    outsidePortfolio?: boolean;
  };
};

export type ExpectedDividend = {
  id: string;
  ticker: string;
  name: string;
  date: string;
  amount: number;
  currency: string;
};

export type TargetAllocation = {
  id: string;
  sector: string;
  targetPct: number;
};
