import { z } from "zod";

import { RISK_PROFILE_LABELS } from "@/lib/constants";
import { CURRENCY_CODES, DEFAULT_CURRENCY_RATES } from "@/lib/currency";
import { DEDUCTION_KINDS } from "@/lib/tax/deductions";

// Zod schemas for the desktop LocalState document and its sub-entities,
// extracted from LocalApiClient to keep the client a thinner router (plan A1).
const currency = "RUB" as const;

// Когда строку в последний раз правили (ISO). Ставится в единственной точке
// сохранения — см. lib/sync/row-stamps.ts, — и хранится ради слияния двух копий
// книги. ОТСУТСТВИЕ отметки значимо: «строка была здесь до отметок», а не
// «правили в начале времён». Поле обязано быть в схеме — Zod выбрасывает
// незаявленные ключи, и без этой строки отметка молча стиралась бы при каждом
// чтении книги.
const updatedAt = z.string().optional();

export const transactionTypeSchema = z.enum(["INCOME", "EXPENSE"]);
export const accountSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  type: z.enum(["CASH", "DEBIT_CARD", "SAVINGS", "BROKERAGE"]),
  balance: z.coerce.number().finite(),
  currency: z.enum(CURRENCY_CODES).default("RUB"),
  isArchived: z.boolean().optional(),
  archivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  // Savings terms (v8): annual rate in percent and how often it is capitalised.
  // Optional — an account without a rate simply earns nothing.
  interestRate: z.coerce.number().finite().min(0).max(1000).optional(),
  interestCompounding: z.enum(["MONTHLY", "QUARTERLY", "YEARLY"]).optional(),
  // Вклад до этой даты; нет — накопительный счёт без срока (lib/accounts/deposits).
  depositEndsOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
});
export const liabilitySchema = z.object({
  updatedAt,
  id: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  kind: z.enum(["CREDIT_CARD", "LOAN", "MORTGAGE", "INSTALLMENT", "OTHER"]),
  balance: z.coerce.number().finite().min(0),
  originalAmount: z.coerce.number().finite().min(0).default(0),
  interestRate: z.coerce.number().finite().min(0).default(0),
  minPayment: z.coerce.number().finite().min(0).default(0),
  dueDay: z.coerce.number().int().min(1).max(31).optional(),
  currency: z.enum(CURRENCY_CODES).default("RUB"),
  // Auto-payment (v5): when enabled, the monthly payment is posted as a real
  // expense on the due day and the balance goes down. lastPaidMonth (YYYY-MM)
  // makes the posting idempotent.
  autoPay: z.boolean().optional(),
  paymentAccountId: z.string().optional(),
  paymentCategoryId: z.string().optional(),
  lastPaidMonth: z.string().optional(),
  // Marked as repaid by the owner (v6): ISO date. A settled debt keeps its
  // history but stops counting anywhere — capital, health score, planning.
  settledAt: z.string().optional()
});
export const categorizationRuleSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  match: z.string().trim().min(1).max(100),
  categoryId: z.string().min(1)
});
export const categorySchema = z.object({
  updatedAt,
  id: z.string().min(1),
  label: z.string().trim().min(1).max(100),
  kind: transactionTypeSchema,
  color: z.string().trim().min(1).max(32).default("#64748b"),
  // The picture the owner chose. Unlisted keys are dropped on load, so a
  // category would lose its icon on the next read without this line.
  icon: z.string().trim().max(64).optional(),
  isEssential: z.boolean().optional(),
  isSubscription: z.boolean().optional(),
  // Траты этой категории идут в налоговый вычет (lib/tax/deductions).
  deduction: z.enum(DEDUCTION_KINDS).optional()
});
export const optionSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(100)
});
export const transactionRowSchema = z.object({
  original: z.object({
    amount: z.number().finite().positive(), currency: z.enum(CURRENCY_CODES),
    rate: z.number().finite().positive()
  }).optional(),
  transferRate: z.number().finite().positive().optional(),
  origin: z.enum(["statement", "reconciliation"]).optional(),
  updatedAt,
  id: z.string().min(1),
  amount: z.coerce.number().finite().positive(),
  type: transactionTypeSchema,
  date: z.string().min(1),
  description: z.string().nullable().optional().default(null),
  account: optionSchema,
  category: optionSchema.extend({
    color: z.string().trim().min(1).max(32).default("#64748b"),
    icon: z.string().trim().max(64).optional()
  }),
  // Optional link to the recurring template that materialized this transaction
  recurringId: z.string().optional(),
  // Free-form cross-cutting labels beyond the category.
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  // Shared id linking the rows of a single split (each row is a normal
  // transaction, so all existing aggregations count them without double-counting).
  splitGroupId: z.string().optional(),
  // Shared id linking the two halves of a transfer between own accounts.
  transferId: z.string().optional(),
  // The debt this payment settles. A debt payment moves money out of an account
  // AND reduces what is owed by the same amount, so it leaves net worth exactly
  // where it was — the capital chart has to know not to count it as spending.
  liabilityId: z.string().optional(),
  // На сколько платёж уменьшил долг, в валюте долга. Меньше суммы платежа,
  // когда заплатили больше остатка: удаление возвращает долгу именно это.
  debtApplied: z.number().finite().min(0).optional(),
  debtPaymentAmount: z.number().finite().positive().optional(),
  // Платёж записал автоплатёж (а не человек): его удаление не возвращает
  // автоплатёж в этом месяце — иначе удалённое создавалось бы снова.
  autoPaid: z.boolean().optional(),
  // Когда операцию записали — порядок внутри одного дня.
  createdAt: z.string().optional(),
  // Где фото чека: уезжает на другие устройства или лежит только здесь.
  // Само фото — отдельной записью (lib/photos/receipt-photo.ts).
  photo: z.enum(["synced", "device"]).optional(),
  // Семейный бюджет (v17, lib/family): кто потратил и общая ли это трата —
  // общая делится поровну между всеми участниками.
  memberId: z.string().min(1).optional(),
  shared: z.boolean().optional()
});
export const budgetRowSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  categoryId: z.string().min(1),
  category: z.string().trim().min(1).max(100),
  color: z.string().trim().min(1).max(32).default("#64748b"),
  limitAmount: z.coerce.number().finite().min(0),
  spent: z.coerce.number().finite().min(0).default(0),
  progress: z.coerce.number().finite().min(0).default(0),
  isExceeded: z.boolean().default(false),
  suggestedLimit: z.coerce.number().finite().min(0).default(0),
  /**
   * The month this limit belongs to ("ГГГГ-ММ"). Absent on records written
   * before limits were kept per month — those act as the limit for any month
   * that has none of its own, so nothing needs rewriting.
   */
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  // Persisted carry-over flag (recomputed amount lives in rolloverAmount).
  rollover: z.boolean().default(false),
  rolloverAmount: z.coerce.number().finite().min(0).default(0)
});
export const goalRowSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  title: z.string().trim().min(1).max(120),
  targetAmount: z.coerce.number().finite().positive(),
  currentAmount: z.coerce.number().finite().min(0),
  deadline: z.string().min(1),
  progress: z.coerce.number().finite().min(0).default(0),
  monthlyContribution: z.coerce.number().finite().min(0).default(0),
  // Optional link to a funding account and a user-set planned monthly
  // contribution (distinct from the computed pace `monthlyContribution`).
  linkedAccountId: z.string().default(""),
  plannedContribution: z.coerce.number().finite().min(0).default(0),
  /**
   * Совместная цель семьи: доля каждого участника, % (lib/family/goal-shares).
   * Нет — поровну на всех. С v19.
   */
  shares: z.record(z.string(), z.coerce.number().finite().min(0)).optional()
});
export const recurringRowSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  amount: z.coerce.number().finite().positive(),
  type: transactionTypeSchema,
  frequency: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]),
  nextDate: z.string().min(1),
  dayOfMonth: z.coerce.number().int().min(1).max(31).optional(),
  description: z.string().nullable().optional().default(null),
  isActive: z.boolean().default(true),
  daysUntilNext: z.coerce.number().finite().default(0),
  isDue: z.boolean().default(false),
  account: optionSchema,
  category: optionSchema.extend({
    color: z.string().trim().min(1).max(32).default("#64748b"),
    icon: z.string().trim().max(64).optional()
  }),
  // Id of the transaction this template last created — kept in sync on edit/delete
  lastTransactionId: z.string().optional(),
  // Пробный период до — сторож лишних трат напоминает за три дня.
  trialEndsOn: z.string().nullable().optional()
});
export const watchlistRowSchema = z.object({
  ticker: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().min(1).max(120),
  assetKind: z.enum(["STOCK", "BOND", "FUND", "GOLD", "OTHER"]).default("STOCK"),
  sector: z.string().trim().min(1).max(80),
  price: z.coerce.number().finite().min(0),
  changeDay: z.coerce.number().finite(),
  change30d: z.coerce.number().finite(),
  risk: z.enum(["LOW", "MEDIUM", "HIGH"]),
  comment: z.string().trim().max(500).default(""),
  /** Exchange lot, as the board reports it; absent on rows saved before it. */
  lotSize: z.coerce.number().finite().positive().optional()
});
// One purchase of a security. Optional on a position: holdings entered before
// v7 (and quick "add suggestion" buys) only carry the resulting average.
export const purchaseLotSchema = z.object({
  tradeId: z.string().optional(),
  date: z.string().min(1),
  quantity: z.coerce.number().finite().positive(),
  price: z.coerce.number().finite().positive()
});
export const portfolioRowSchema = z.object({
  ticker: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().min(1).max(120),
  // What the holding is. Absent on positions saved before the app knew about
  // anything but shares; readers treat that as a share.
  assetKind: z.enum(["STOCK", "BOND", "FUND", "GOLD", "OTHER"]).optional(),
  sector: z.string().trim().min(1).max(80),
  /** Set by hand on the position; wins over the market directory's industry. */
  sectorOverride: z.string().trim().min(1).max(60).optional(),
  quantity: z.coerce.number().finite().positive(),
  averageBuyPrice: z.coerce.number().finite().positive(),
  currentPrice: z.coerce.number().finite().min(0),
  currentValue: z.coerce.number().finite().min(0),
  pnl: z.coerce.number().finite(),
  share: z.coerce.number().finite().min(0),
  risk: z.enum(["LOW", "MEDIUM", "HIGH"]),
  lots: z.array(purchaseLotSchema).optional()
});
// A realized investment event for the tax report: a sale (with per-share buy/
// sell prices) or a dividend. Kept separate from the current-holdings list.
export const realizedEventSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  type: z.enum(["SELL", "DIVIDEND"]),
  ticker: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().max(120).default(""),
  date: z.string().min(1),
  quantity: z.coerce.number().finite().min(0).default(0),
  sellPrice: z.coerce.number().finite().min(0).default(0),
  buyPrice: z.coerce.number().finite().min(0).default(0),
  amount: z.coerce.number().finite().min(0).default(0),
  grossAmount: z.coerce.number().finite().positive().optional(),
  payoutDate: z.string().date().optional(),
  fee: z.coerce.number().finite().min(0).default(0),
  currency: z.enum(CURRENCY_CODES).default("RUB"),
  /**
   * What a sale took out of the portfolio, so deleting the record can put it
   * back: the lots it drained, the average the position had before it, the row
   * itself when the sale emptied it, and the income row the money arrived as.
   * Absent on dividends and on sales of a ticker that was not held — unless the
   * proceeds of such a sale went to an account (then only the income row).
   */
  soldFrom: z
    .object({
      averageBuyPrice: z.coerce.number().finite().min(0).default(0),
      lots: z.array(purchaseLotSchema).optional(),
      position: portfolioRowSchema.optional(),
      automaticCost: z.boolean().optional(),
      transactionId: z.string().min(1).optional(),
      // Продажа бумаги, которой не было в портфеле: отмена снимает только деньги.
      outsidePortfolio: z.boolean().optional()
    })
    .optional()
});

export const expectedDividendSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  ticker: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().max(120).default(""),
  date: z.string().min(1),
  amount: z.coerce.number().finite().min(0).default(0),
  currency: z.enum(CURRENCY_CODES).default("RUB")
});

// A user "flag" on a company fundamental: notify when the metric crosses a
// threshold (e.g. ETLN debt_ebitda > 3.5). Desktop-only (needs the HTTP plugin).
export const marketAlertSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  ticker: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .transform((value) => value.toUpperCase()),
  metric: z.string().trim().min(1).max(40),
  op: z.enum([">", "<", ">=", "<="]),
  value: z.coerce.number().finite(),
  lastFiredAt: z.string().optional()
});

export const targetAllocationSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  sector: z.string().trim().min(1).max(60),
  targetPct: z.coerce.number().finite().min(0).max(100)
});

export const investmentSchema = z.object({
  purchaseDebits: z.array(z.object({
    id: z.string().min(1), ticker: z.string().min(1), date: z.string(),
    accountId: z.string().min(1), accountName: z.string(),
    amount: z.number().finite().positive(), reversedOn: z.string().optional()
  })).optional(),
  source: z.enum(["database", "demo-fallback"]).default("database"),
  currency: z.enum(CURRENCY_CODES).default("RUB"),
  riskProfile: z.string().trim().min(1).default(RISK_PROFILE_LABELS.MODERATE),
  securities: z.array(watchlistRowSchema).default([]),
  watchlist: z.array(watchlistRowSchema).default([]),
  portfolio: z.array(portfolioRowSchema).default([]),
  structure: z
    .array(
      z.object({
        name: z.string().min(1),
        value: z.coerce.number().finite(),
        fill: z.string().optional()
      })
    )
    .default([]),
  sectorStructure: z
    .array(
      z.object({
        name: z.string().min(1),
        value: z.coerce.number().finite(),
        fill: z.string().optional()
      })
    )
    .default([]),
  // Declared on the type and written on every /investments read, but missing
  // here — so Zod quietly dropped the breakdown by asset kind on load.
  assetStructure: z
    .array(
      z.object({
        name: z.string().min(1),
        value: z.coerce.number().finite(),
        fill: z.string().optional()
      })
    )
    .default([]),
  risks: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        description: z.string().min(1),
        severity: z.enum(["INFO", "SUCCESS", "WARNING", "CRITICAL"])
      })
    )
    .default([]),
  education: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        description: z.string().min(1),
        severity: z.enum(["INFO", "SUCCESS", "WARNING", "CRITICAL"])
      })
    )
    .default([])
});
// One planned amount for one category in one month. `categoryId` is a real
// category, except for OPENING_BALANCE_ID which holds the money the month was
// started with — a figure the owner sets, since no operation records it.
export const planEntrySchema = z.object({
  updatedAt,
  month: z.string().regex(/^\d{4}-\d{2}$/),
  categoryId: z.string().min(1),
  amount: z.coerce.number().finite().min(0)
});
// Two comments per month, one against each band: what the plan was for, and
// what the month turned out to be.
export const planNoteSchema = z.object({
  updatedAt,
  month: z.string().regex(/^\d{4}-\d{2}$/),
  note: z.string().trim().max(500),
  factNote: z.string().trim().max(500).default("")
});

// Таблица бюджета (lib/sheet): столбцы, ячейки, месяцы-строки и цели.
const sheetMonth = z.string().regex(/^\d{4}-\d{2}$/);
/**
 * Строка-месяц таблицы. У главной таблицы id — сам месяц («2026-10»), у других
 * листов — «лист|месяц»: месяцы листов независимы, и одинаковый id у двух
 * листов слился бы в одну строку.
 */
const sheetMonthId = z.string().regex(/^(?:[A-Za-z0-9_-]+\|)?\d{4}-\d{2}$/);
export const sheetColumnSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  kind: z.enum([
    "opening",
    "income",
    "expense",
    "toSavings",
    "fromSavings",
    "savingsOpening",
    "savingsIncome",
    "note"
  ]),
  categoryId: z.string().nullable().optional(),
  order: z.coerce.number().finite(),
  hidden: z.boolean().optional(),
  // Чей это столбец: нет — главной таблицы, иначе — листа с этим id (v17).
  sheetId: z.string().min(1).optional()
});
export const sheetCellSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  month: sheetMonth,
  columnId: z.string().min(1),
  input: z.string().max(500)
});
export const sheetMonthSchema = z.object({
  updatedAt,
  id: sheetMonthId,
  sheetId: z.string().min(1).optional()
});
export const sheetTargetSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  label: z.string().trim().min(1).max(80),
  date: z.string().max(10),
  amount: z.coerce.number().finite(),
  sheetId: z.string().min(1).optional()
});

/**
 * Лист книги таблиц (v17): бюджетный — месяцы × статьи со счётом остатка и
 * итога, свободный — клетки как в Excel, перенесённые листы любой формы.
 * Главная таблица — лист с id «main»; её строки листа не носят.
 */
export const sheetSchema = z.object({
  updatedAt,
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["budget", "free"]),
  order: z.coerce.number().finite(),
  rows: z.coerce.number().int().min(1).max(2000).optional(),
  cols: z.coerce.number().int().min(1).max(200).optional()
});
/** Клетка свободного листа: «лист|строка|столбец», ввод как набрал человек. */
export const freeCellSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  sheetId: z.string().min(1),
  r: z.coerce.number().int().min(0).max(1999),
  c: z.coerce.number().int().min(0).max(199),
  input: z.string().max(500)
});

/** Участник семейного бюджета (lib/family). */
export const memberSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  name: z.string().trim().min(1).max(40),
  color: z.string().trim().min(1).max(32).default("#64748b"),
  /**
   * С какого дня в семье (YYYY-MM-DD). Общие траты до этого дня его не
   * касаются. Нет — был всегда (участники, заведённые до v18).
   */
  since: z.string().optional()
});
/** «Рассчитались»: один участник отдал другому — долг по общим тратам гасится. */
export const familySettlementSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  amount: z.coerce.number().finite().positive(),
  date: z.string().min(1)
});

// Кэшбэк: условия карты на месяц (lib/cashback). categoryId «*» — на всё прочее.
export const cashbackRuleSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  accountId: z.string().min(1),
  month: sheetMonth,
  categoryId: z.string().min(1),
  percent: z.coerce.number().finite().min(0).max(100),
  limit: z.coerce.number().finite().min(0).optional()
});
// Поездка (lib/trips): даты, бюджет в своей валюте и метка для операций.
export const tripSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  budget: z.coerce.number().finite().min(0).default(0),
  currency: z.enum(CURRENCY_CODES).default("RUB"),
  tag: z.string().trim().min(1).max(40)
});
// Вычеты по году: уплаченный НДФЛ (если человек знает точно) и сколько детей учится.
export const deductionYearSchema = z.object({
  updatedAt,
  id: z.string().regex(/^\d{4}$/),
  taxPaid: z.coerce.number().finite().min(0).optional(),
  children: z.coerce.number().int().min(1).max(20).optional()
});

export const goalMovementSchema = z.object({
  updatedAt,
  id: z.string().min(1),
  goalId: z.string().min(1),
  accountDelta: z.number().finite().optional(),
  accountCurrency: z.enum(CURRENCY_CODES).optional(),
  accountId: z.string().min(1),
  amount: z.coerce.number().finite(),
  date: z.string().min(1),
  /** Кто из семьи пополнил или снял. С v19. */
  memberId: z.string().min(1).optional()
});

export const localStateSchema = z.object({
  schemaVersion: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
    z.literal(7),
    z.literal(8),
    z.literal(9),
    z.literal(10),
    z.literal(11),
    z.literal(12),
    z.literal(13),
    z.literal(14),
    z.literal(15),
    z.literal(16),
    z.literal(17),
    z.literal(18),
    z.literal(19)
  ]),
  currency: z.enum(CURRENCY_CODES).default("RUB"),
  /**
   * Следы удалённых строк — см. lib/sync/row-stamps.
   *
   * Поле обязано быть ЗДЕСЬ, а не только в типе: z.object без strict молча
   * срезает всё, чего не знает. Забудь мы его описать — след уходил бы в
   * небытие при каждом разборе книги, и слияние возвращало бы удалённые
   * операции обратно, а заметить это было бы нечем.
   */
  deletions: z
    .array(
      z.object({
        collection: z.string().min(1),
        key: z.string().min(1),
        deletedAt: z.string().min(1)
      })
    )
    .default([]),
  // Live FX rates (RUB per 1 unit of a currency), refreshed from the CBR feed
  // and cached here so cross-currency capital is a single honest number offline.
  currencyRates: z
    .record(z.string(), z.coerce.number().finite().positive())
    .default(() => ({ ...DEFAULT_CURRENCY_RATES })),
  currencyRatesUpdatedAt: z.string().nullable().optional().default(null),
  liabilities: z.array(liabilitySchema).default([]),
  rules: z.array(categorizationRuleSchema).default([]),
  autoMaterializeRecurring: z.boolean().default(false),
  paymentReminders: z.boolean().default(false),
  aiEnabled: z.boolean().default(false),
  aiProvider: z.string().default("anthropic"),
  aiEffort: z.string().default("medium"),
  aiApiKey: z.string().default(""),
  aiModel: z.string().default(""),
  netWorthSnapshots: z
    .array(z.object({ date: z.string().min(1), value: z.coerce.number().finite() }))
    .default([]),
  portfolioSnapshots: z
    .array(
      z.object({
        date: z.string().min(1),
        value: z.coerce.number().finite(),
        invested: z.coerce.number().finite()
      })
    )
    .default([]),
  realizedInvestmentEvents: z.array(realizedEventSchema).default([]),
  expectedDividends: z.array(expectedDividendSchema).default([]),
  targetAllocations: z.array(targetAllocationSchema).default([]),
  marketAlerts: z.array(marketAlertSchema).default([]),
  demoMode: z.boolean().default(false),
  emergencyFundMonthsTarget: z.coerce
    .number()
    .int()
    .refine((value) => [3, 6, 12].includes(value))
    .default(6),
  riskProfileCode: z.enum(["CONSERVATIVE", "MODERATE", "AGGRESSIVE"]).default("MODERATE"),
  accounts: z.array(accountSchema),
  categories: z.array(categorySchema),
  // Plan/fact: what the owner intends to earn and spend per month.
  plans: z.array(planEntrySchema).default([]),
  planNotes: z.array(planNoteSchema).default([]),
  // Months the owner asked the plan/fact grid to show even though nothing has
  // happened in them yet — next month to plan ahead, or an earlier one they
  // want to fill in by hand. A month with operations or a plan appears without
  // being listed here.
  planMonths: z.array(z.string().regex(/^\d{4}-\d{2}$/)).default([]),
  // Money moved from an account into a saving goal. It changes a balance without
  // recording an operation, so plan/fact — which winds today's balances back
  // through the operations — needs the movement written down to stay right about
  // the months before it.
  goalMovements: z.array(goalMovementSchema).default([]),
  sheetColumns: z.array(sheetColumnSchema).default([]),
  sheetCells: z.array(sheetCellSchema).default([]),
  sheetMonths: z.array(sheetMonthSchema).default([]),
  sheetTargets: z.array(sheetTargetSchema).default([]),
  sheets: z.array(sheetSchema).default([]),
  members: z.array(memberSchema).default([]),
  familySettlements: z.array(familySettlementSchema).default([]),
  freeCells: z.array(freeCellSchema).default([]),
  cashbackRules: z.array(cashbackRuleSchema).default([]),
  trips: z.array(tripSchema).default([]),
  deductionYears: z.array(deductionYearSchema).default([]),
  // Таблица до переноса из Excel — ради «Отменить перенос». Не строки:
  // одна копия на устройство, в слияние не идёт.
  sheetBackup: z
    .object({
      takenAt: z.string(),
      columns: z.array(sheetColumnSchema),
      cells: z.array(sheetCellSchema),
      months: z.array(sheetMonth),
      targets: z.array(sheetTargetSchema)
    })
    .nullable()
    .optional(),
  // То же для остальных листов — по id листа.
  sheetBackups: z
    .record(
      z.string(),
      z.object({
        takenAt: z.string(),
        columns: z.array(sheetColumnSchema),
        cells: z.array(sheetCellSchema),
        months: z.array(sheetMonth),
        targets: z.array(sheetTargetSchema)
      })
    )
    .optional(),
  transactions: z.array(transactionRowSchema).default([]),
  budgets: z.array(budgetRowSchema).default([]),
  goals: z.array(goalRowSchema).default([]),
  recurringTransactions: z.array(recurringRowSchema).default([]),
  investments: investmentSchema.default(() => ({
    source: "demo-fallback" as const,
    currency,
    riskProfile: RISK_PROFILE_LABELS.MODERATE,
    securities: [],
    watchlist: [],
    portfolio: [],
    structure: [],
    sectorStructure: [],
    assetStructure: [],
    risks: [],
    education: []
  })),
  theme: z.enum(["light", "dark", "system"]).default("system"),
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
  defaultTransactionType: z.enum(["INCOME", "EXPENSE"]).default("EXPENSE"),
  lastBackupAt: z.string().nullable().optional().default(null),
  importBatches: z
    .array(
      z.object({
        updatedAt,
        id: z.string().min(1),
        importedAt: z.string().min(1),
        transactionIds: z.array(z.string().min(1))
      })
    )
    .optional()
    .default([])
});

/**
 * The row collections a damaged document can be rescued by dropping bad entries
 * from. Listed by hand rather than derived from the schema: a collection that
 * is forgotten here simply is not salvaged, which is the safe direction.
 */
const SALVAGEABLE = {
  accounts: accountSchema,
  categories: categorySchema,
  transactions: transactionRowSchema,
  budgets: budgetRowSchema,
  goals: goalRowSchema,
  recurringTransactions: recurringRowSchema,
  liabilities: liabilitySchema,
  rules: categorizationRuleSchema,
  plans: planEntrySchema,
  planNotes: planNoteSchema,
  realizedInvestmentEvents: realizedEventSchema,
  expectedDividends: expectedDividendSchema,
  targetAllocations: targetAllocationSchema,
  marketAlerts: marketAlertSchema,
  cashbackRules: cashbackRuleSchema,
  trips: tripSchema,
  deductionYears: deductionYearSchema
} as const;

/**
 * Reads what can still be read out of a document the strict schema rejects.
 *
 * One unparseable row used to condemn the whole ledger — and the reader's
 * answer was to replace it with an empty state, which is the worst possible
 * answer for the only copy of someone's money. Dropping the bad rows keeps
 * everything else; if even that does not parse, the caller leaves the stored
 * document alone and says so out loud.
 */
export function salvageLocalState(
  raw: unknown
): { state: z.infer<typeof localStateSchema>; dropped: number } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  // Глубокая копия: ниже из неё вырезаются строки и на вложенных уровнях, а
  // прочитанное с диска должно остаться как было — его же кладут в запасную
  // копию.
  const copy = structuredClone(raw) as Record<string, unknown>;
  let dropped = 0;
  for (const [field, schema] of Object.entries(SALVAGEABLE)) {
    const value = copy[field];
    if (!Array.isArray(value)) continue;
    const kept = value.filter((row) => schema.safeParse(row).success);
    dropped += value.length - kept.length;
    copy[field] = kept;
  }

  // Остальное — по месту ошибки, а не по списку. Список выше помнит не всё:
  // одна лишняя строка в участниках семьи, расчётах или снимках капитала, одно
  // число вне рамок в настройке — и спасение возвращало null, то есть книга
  // не читалась целиком. Поэтому: строка массива, на которую указала ошибка,
  // убирается; поле верхнего уровня, не массив, убирается, и на его место
  // встаёт значение по умолчанию. Кругов — с запасом, но не бесконечно.
  for (let round = 0; round < 50; round += 1) {
    const parsed = localStateSchema.safeParse(copy);
    if (parsed.success) return { state: parsed.data, dropped };
    let changed = false;
    for (const issue of parsed.error.issues) {
      if (dropAt(copy, issue.path)) {
        changed = true;
        if (issue.path.some((step) => typeof step === "number")) dropped += 1;
        break;
      }
    }
    if (!changed) return null;
  }
  return null;
}

/**
 * Убрать то, на что указала ошибка: строку самого глубокого массива на пути
 * («investments.portfolio.3» — третью бумагу, а не весь портфель), а если
 * массивов на пути нет — поле верхнего уровня, чтобы встало значение по
 * умолчанию. Номер версии не трогается никогда: без него книга не та.
 */
function dropAt(root: Record<string, unknown>, path: readonly PropertyKey[]): boolean {
  let node: unknown = root;
  let deepest: { list: unknown[]; index: number } | null = null;
  for (const step of path) {
    if (node === null || typeof node !== "object") break;
    if (Array.isArray(node) && typeof step === "number" && step < node.length) {
      deepest = { list: node, index: step };
    }
    node = (node as Record<PropertyKey, unknown>)[step as string];
  }
  if (deepest) {
    deepest.list.splice(deepest.index, 1);
    return true;
  }
  const field = path[0];
  if (typeof field === "string" && field !== "schemaVersion" && field in root) {
    delete root[field];
    return true;
  }
  return false;
}
