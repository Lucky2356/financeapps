// Настройки, курсы валют и резервная копия документа.

import type { SettingsPageData } from "@/lib/data";
import { toFormObject } from "@/lib/api/local/helpers";
import { convert, isSupportedCurrency, type CurrencyRates } from "@/lib/currency";
import { APP_VERSION, RISK_PROFILE_LABELS } from "@/lib/constants";
import type { LocalState } from "@/lib/api/local/state";
import { ratesOf } from "@/lib/api/local/money";
import { apiText } from "@/lib/i18n/api-text";
import { roundMoney } from "@/lib/utils";

// Older books omitted optional empty sections. New portable archives always
// write them so that an absent array can be distinguished from an empty one.
export const ARCHIVE_ARRAYS = [
  "deletions", "portfolioSnapshots", "goalMovements", "members", "familySettlements",
  "sheetColumns", "sheetCells", "sheetTargets", "sheetMonths", "sheets", "freeCells",
  "cashbackRules", "trips", "deductionYears", "planMonths", "importBatches"
] as const satisfies readonly (keyof LocalState)[];

// Only books written by a complete-section writer carry this disk-only
// marker. Older v19 books legitimately omit empty sections. A free worksheet,
// however, was always saved with its cell array, even if it contained no data.
export function completeBookSections(raw: unknown) {
  if (!raw || typeof raw !== "object") return false;
  const book = raw as Record<string, unknown>;
  if (book.schemaVersion !== 19) return book.localSectionsVersion === undefined;
  const investments = book.investments as Record<string, unknown> | undefined;
  if (!["transactions", "accounts", "categories", "liabilities", "goals", "budgets",
    "recurringTransactions", "plans", "rules", "netWorthSnapshots", "realizedInvestmentEvents",
    "marketAlerts", "expectedDividends", "targetAllocations", "planNotes"]
    .every(key => Array.isArray(book[key])) || !book.currency || !book.currencyRates ||
    !Array.isArray(investments?.portfolio) || !Array.isArray(investments.watchlist)) return false;
  if (book.localSectionsVersion === undefined) {
    return Array.isArray(book.freeCells) || !Array.isArray(book.sheets) ||
      !book.sheets.some(sheet => sheet?.kind === "free");
  }
  return book.localSectionsVersion === 1 && ARCHIVE_ARRAYS.every(key => Array.isArray(book[key])) &&
    Array.isArray(investments.purchaseDebits);
}

export function storedBook(state: LocalState) {
  return {
    ...state,
    ...Object.fromEntries(ARCHIVE_ARRAYS.map(key => [key, state[key] ?? []])),
    investments: { ...state.investments, purchaseDebits: state.investments.purchaseDebits ?? [] },
    localSectionsVersion: 1
  };
}

/**
 * The exported document, plus the version of the app that wrote it.
 *
 * The restore window used to show `schemaVersion` under the word "Версия",
 * and that number — 14 — is the internal shape of the data, not the release.
 * It answered a question nobody asks with an answer nobody can use. The
 * release goes in beside it; restore ignores the extra field (the state
 * schema drops what it does not declare), so older builds read these files
 * unchanged and files written before this change simply have no version to
 * show.
 */
export async function backupDocument(
  state: LocalState
): Promise<LocalState & { appVersion: string; archiveVersion: 1 }> {
  // The AI provider key is a secret and does NOT travel with the data. A copy
  // is written to a cloud folder on a schedule and moved between devices by
  // whatever is at hand — a cable, a messenger — and a key that rides along
  // ends up wherever the file does. It is also the one thing in here nobody
  // needs restored: it belongs to the machine, not to the ledger.
  return {
    ...state,
    ...Object.fromEntries(ARCHIVE_ARRAYS.map(key => [key, state[key] ?? []])),
    aiApiKey: "",
    appVersion: APP_VERSION,
    archiveVersion: 1,
    accounts: state.accounts.map((account) => ({ ...account })),
    categories: state.categories.map((category) => ({ ...category })),
    transactions: state.transactions.map((transaction) => ({ ...transaction })),
    budgets: state.budgets.map((budget) => ({ ...budget })),
    goals: state.goals.map((goal) => ({ ...goal })),
    recurringTransactions: state.recurringTransactions.map((transaction) => ({ ...transaction })),
    // Портфель — каким он сохранён, с последними известными ценами. Раньше
    // копия пересчитывала его по бирже: справочник, история по каждой бумаге —
    // каждый запрос до десяти секунд, если биржа молчит. Копию ждут
    // «Объединить» и «Сохранить копию и заменить» при подключении устройства,
    // и без связи с биржей кнопка висела по полминуты, ничего не говоря.
    // Котировки в копии не нужны: после восстановления их освежит первое же
    // открытие «Инвестиций».
    investments: structuredClone({ ...state.investments, purchaseDebits: state.investments.purchaseDebits ?? [] }),
    importBatches: [...(state.importBatches ?? [])]
  };
}

export function updateSettings(state: LocalState, body: unknown) {
  // Partial update: only fields actually present in the payload are changed,
  // so a single-field save (e.g. the sidebar theme toggle sending just
  // { theme }) does not reset every other setting to its default.
  const raw = (body ?? {}) as Record<string, unknown>;
  const input = toFormObject(body);
  if (input.currency && raw.expectedRate !== undefined &&
      (raw.expectedBase !== state.currency ||
       Number(raw.expectedRate) !== convert(1, state.currency, input.currency, ratesOf(state)))) {
    throw new Error(apiText("api.edit.stale"));
  }
  if (raw.demoMode !== undefined) {
    state.demoMode = raw.demoMode === true || raw.demoMode === "true" || raw.demoMode === "on";
  }
  if (input.riskProfileCode) {
    state.riskProfileCode = input.riskProfileCode as LocalState["riskProfileCode"];
  }
  if (input.currency && isSupportedCurrency(input.currency)) {
    // The app's currency is the one every total is shown in; an account keeps
    // the money it actually holds. Stamping the new currency onto every
    // account left 500 000 ₽ reading as 500 000 $, and a rate table nobody
    // was using — the totals now convert through it instead.
    if (input.currency !== state.currency) rebaseAmounts(state, state.currency, input.currency);
    state.currency = input.currency;
  }
  if (input.emergencyFundMonthsTarget !== undefined && input.emergencyFundMonthsTarget !== "") {
    state.emergencyFundMonthsTarget = Number(input.emergencyFundMonthsTarget);
  }
  if (input.theme && ["light", "dark", "system"].includes(input.theme)) {
    state.theme = input.theme as LocalState["theme"];
  }
  if (input.density && ["comfortable", "compact"].includes(input.density)) {
    state.density = input.density as LocalState["density"];
  }
  if (
    input.defaultTransactionType &&
    ["INCOME", "EXPENSE"].includes(input.defaultTransactionType)
  ) {
    state.defaultTransactionType =
      input.defaultTransactionType as LocalState["defaultTransactionType"];
  }
  if (raw.autoMaterializeRecurring !== undefined) {
    state.autoMaterializeRecurring =
      raw.autoMaterializeRecurring === true ||
      raw.autoMaterializeRecurring === "true" ||
      raw.autoMaterializeRecurring === "on";
  }
  if (raw.paymentReminders !== undefined) {
    state.paymentReminders =
      raw.paymentReminders === true ||
      raw.paymentReminders === "true" ||
      raw.paymentReminders === "on";
  }
  if (raw.aiEnabled !== undefined) {
    state.aiEnabled = raw.aiEnabled === true || raw.aiEnabled === "true" || raw.aiEnabled === "on";
  }
  if (raw.aiProvider !== undefined) {
    // Only accept a string; anything else falls back to the default provider
    // (avoids stringifying an object to "[object Object]").
    state.aiProvider =
      typeof raw.aiProvider === "string" ? raw.aiProvider.trim() || "anthropic" : "anthropic";
  }
  if (raw.aiEffort !== undefined) {
    state.aiEffort = typeof raw.aiEffort === "string" ? raw.aiEffort.trim() || "medium" : "medium";
  }
  if (raw.aiApiKey !== undefined) {
    state.aiApiKey = String(raw.aiApiKey ?? "").trim();
  }
  if (raw.aiModel !== undefined) {
    state.aiModel = String(raw.aiModel ?? "").trim();
  }
  return settingsPage(state);
}

/**
 * Суммы, записанные в основной валюте, — в новую основную.
 *
 * Счета держат свою валюту, а цели, их движения, лимиты, план и снимки
 * капитала — основную. Смена основной меняла одно поле, и 90 000 ₽ в цели
 * читались как 90 000 $: капитал вырастал в сто раз, а удаление цели
 * возвращало на рублёвый счёт девять миллионов. Теперь всё это пересчитывается
 * по текущему курсу вместе со сменой.
 */
export function rebaseAmounts(state: LocalState, from: string, to: string, rates = ratesOf(state)) {
  const move = (amount: number) => roundMoney(convert(amount, from, to, rates));
  state.cashbackRules = (state.cashbackRules ?? []).map(rule =>
    rule.limit === undefined ? rule : { ...rule, limit: move(rule.limit) });
  state.goals = state.goals.map((goal) => ({
    ...goal,
    targetAmount: move(goal.targetAmount),
    currentAmount: move(goal.currentAmount),
    monthlyContribution: move(goal.monthlyContribution ?? 0),
    plannedContribution: move(goal.plannedContribution ?? 0)
  }));
  state.goalMovements = (state.goalMovements ?? []).map((movement) => ({
    ...movement,
    amount: move(movement.amount)
  }));
  state.familySettlements = (state.familySettlements ?? []).map((row) => ({
    ...row,
    amount: move(row.amount)
  }));
  state.budgets = state.budgets.map((budget) => ({
    ...budget,
    limitAmount: move(budget.limitAmount),
    rolloverAmount: move(budget.rolloverAmount)
  }));
  state.plans = state.plans.map((entry) => ({ ...entry, amount: move(entry.amount) }));
  state.netWorthSnapshots = (state.netWorthSnapshots ?? []).map((snapshot) => ({
    ...snapshot,
    value: move(snapshot.value)
  }));
}

// Merges a fresh FX table (RUB per unit, fetched client-side from the CBR feed)
// into the cached rates. Only positive finite rates for supported currencies
// are accepted; RUB stays pinned to 1. Records the refresh time so the UI can
// show how fresh the numbers are.
export function updateFxRates(
  state: LocalState,
  body: unknown
): { updatedAt: string; rates: CurrencyRates } {
  const incoming = (body as { rates?: Record<string, unknown> } | undefined)?.rates ?? {};
  const next: CurrencyRates = { ...ratesOf(state), RUB: 1 };
  let accepted = false;
  for (const [code, value] of Object.entries(incoming)) {
    if (!isSupportedCurrency(code) || code === "RUB") continue;
    if (typeof value !== "number" && typeof value !== "string") continue;
    const rate = Number(value);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    next[code] = rate;
    accepted = true;
  }
  if (!accepted) throw new Error(apiText("api.fx.empty"));
  state.currencyRates = next;
  state.currencyRatesUpdatedAt = new Date().toISOString();
  return { updatedAt: state.currencyRatesUpdatedAt, rates: next };
}

export function settingsPage(state: LocalState): SettingsPageData {
  return {
    source: "database",
    currency: state.currency,
    demoMode: state.demoMode,
    emergencyFundMonthsTarget: state.emergencyFundMonthsTarget,
    riskProfileCode: state.riskProfileCode,
    theme: state.theme ?? "system",
    density: state.density ?? "comfortable",
    defaultTransactionType: state.defaultTransactionType ?? "EXPENSE",
    autoMaterializeRecurring: state.autoMaterializeRecurring ?? false,
    paymentReminders: state.paymentReminders ?? false,
    aiEnabled: state.aiEnabled ?? false,
    aiProvider: state.aiProvider ?? "anthropic",
    aiEffort: state.aiEffort ?? "medium",
    aiApiKey: state.aiApiKey ?? "",
    aiModel: state.aiModel ?? "",
    currencyRatesUpdatedAt: state.currencyRatesUpdatedAt ?? null,
    riskProfiles: [
      {
        id: "risk-conservative",
        code: "CONSERVATIVE",
        title: RISK_PROFILE_LABELS.CONSERVATIVE,
        description: "Стабильность и контроль просадки."
      },
      {
        id: "risk-moderate",
        code: "MODERATE",
        title: RISK_PROFILE_LABELS.MODERATE,
        description: "Баланс роста и риска."
      },
      {
        id: "risk-aggressive",
        code: "AGGRESSIVE",
        title: RISK_PROFILE_LABELS.AGGRESSIVE,
        description: "Готовность к заметной волатильности."
      }
    ]
  };
}
