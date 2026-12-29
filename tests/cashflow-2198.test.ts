import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { simulate } from "@/lib/whatif/simulate";
import { CashflowForecastService } from "@/services/CashflowForecastService";
import { projectScenario } from "@/services/ScenarioPlanningService";

afterEach(() => {
  vi.useRealTimers();
});

function ledger() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 0, 15, 12));
  return new LocalApiClient(new MemoryStorageAdapter());
}

describe("Сверка плана с движением денег", () => {
  it("капитализирует проценты в центах, затем переводит каждое начисление в рубли", async () => {
    const api = ledger();
    await api.post("/accounts", {
      name: "USD",
      type: "SAVINGS",
      balance: "100.49",
      currency: "USD",
      interestRate: "12"
    });
    const plan = await api.get("/recurring");
    let cents = 10049;
    const credits = Array.from({ length: 12 }, () => {
      const credit = Math.floor((cents + 50) / 100);
      cents += credit;
      return (credit * 90) / 100;
    });
    expect(plan.interestAccruals.map((item) => item.amount)).toEqual(credits);
    expect(plan.summary.monthlyPlannedIncome).toBe(Math.round(((cents - 10049) * 90) / 12) / 100);
    const forecast = await api.get("/forecast");
    expect(forecast.events.map((item) => item.amount)).toEqual(credits.slice(0, 3));
    // 100.49 + 1.00 + 1.01 + 1.03 = 103.53 USD (третий платёж округляет 1.025 вверх).
    expect(forecast.forecast90dBalance).toBe(9317.7);
  });

  it("учитывает 52 еженедельные оплаты за 12 месяцев и активный флаг JSON", async () => {
    const api = ledger();
    const card = await api.post("/accounts", {
      name: "Карта",
      type: "DEBIT_CARD",
      balance: "10000",
      currency: "RUB"
    });
    await api.post("/recurring", {
      accountId: card.id,
      categoryId: "cat-food",
      type: "EXPENSE",
      amount: "120",
      frequency: "WEEKLY",
      isActive: true,
      nextDate: "2026-01-17"
    });
    expect((await api.get("/recurring")).summary.monthlyPlannedExpense).toBe(520);
    expect((await api.get("/forecast")).plannedExpense30d).toBe(600);
  });

  it("проводит выбранный автоплатёж один раз, исключая погашенную ссуду", async () => {
    const api = ledger();
    const card = await api.post("/accounts", {
      name: "Карта",
      type: "DEBIT_CARD",
      balance: "10000",
      currency: "RUB"
    });
    const loan = {
      name: "Кредит",
      kind: "LOAN",
      balance: "250",
      originalAmount: "500",
      minPayment: "100",
      dueDay: "15",
      currency: "RUB",
      paymentAccountId: card.id,
      paymentCategoryId: "cat-food",
      autoPay: true
    };
    await api.post("/debts", loan);
    await api.post("/debts", { ...loan, name: "Погашен", settled: true });
    expect((await api.post("/debts/auto-pay", {})).posted).toBe(1);
    expect((await api.post("/debts/auto-pay", {})).posted).toBe(0);
    expect((await api.get("/accounts")).accounts[0].balance).toBe(9900);
    expect((await api.get("/forecast")).events.map((item) => item.amount)).toEqual([100, 50]);
  });

  it("учитывает недоплату, аванс, короткий месяц и остаток рассрочки", () => {
    const forecast = new CashflowForecastService().build({
      source: "database",
      currency: "RUB",
      today: new Date(2026, 0, 15),
      horizonDays: 110,
      accounts: [],
      recurringTransactions: [],
      goals: [],
      liabilities: [
        {
          id: "loan",
          name: "Рассрочка",
          kind: "INSTALLMENT",
          balance: 220,
          originalAmount: 380,
          progress: 42,
          currency: "RUB",
          minPayment: 100,
          interestRate: 0,
          dueDay: 31,
          remainingDue: 40,
          futureDue: { "2026-02": 0 }
        }
      ]
    });
    expect(forecast.events.map((item) => [item.date.slice(0, 10), item.amount])).toEqual([
      ["2026-01-31", 40],
      ["2026-03-31", 100],
      ["2026-04-30", 80]
    ]);
    expect(forecast.plannedExpense90d).toBe(140);
  });

  it("не объявляет отрицательный остаток стабильным даже без ожидаемых операций", () => {
    const forecast = new CashflowForecastService().build({
      source: "database",
      currency: "RUB",
      recurringTransactions: [],
      goals: [],
      accounts: [{ id: "a", name: "Карта", type: "DEBIT_CARD", balance: -0.01, currency: "RUB" }]
    });
    expect(forecast.warnings.map((item) => item.id)).toContain("negative-balance");
  });

  it("не создаёт дефицит на точном нуле", () => {
    const result = projectScenario({
      startingBalance: 0.3,
      monthlyIncome: 0,
      monthlyExpense: 0.1,
      extraSavingsPerMonth: 0,
      oneTimeExpense: 0,
      oneTimeMonth: 1,
      months: 3
    });
    expect(result.scenarioShortfallMonth).toBeNull();
    expect(result.scenarioEnding).toBe(0);
  });

  it("округляет половину копейки процентов и не удлиняет срок цели на месяц", () => {
    const result = simulate(
      {
        liquid: 500,
        savings: 0,
        avgIncome: 200,
        avgExpense: 0,
        debtPayments: 0,
        cushionTarget: 3,
        currency: "RUB",
        goals: [{ id: "g", title: "Цель", target: 0.28, saved: 0, monthly: 0.01 }]
      },
      { amount: 100.5, mode: "credit", from: "liquid", months: 1, ratePercent: 12, downPayment: 0 }
    );
    expect(result.overpayment).toBe(1.01);
    expect(result.goals[0].before).toBe(28);
  });
});
