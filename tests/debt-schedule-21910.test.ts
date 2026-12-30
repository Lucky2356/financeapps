import { afterEach, expect, it, vi } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { filterForecastEvents, forecastFilterOptions } from "@/lib/forecast-filter";
import { simulate } from "@/lib/whatif/simulate";
import { estimatedPayoffDate } from "@/lib/debts/payment-steps";

afterEach(() => vi.useRealTimers());

const cash = {
  amount: 100, mode: "cash", from: "liquid", months: 12, ratePercent: 0, downPayment: 0
} as const;

async function setup() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 12, 12));
  const api = new LocalApiClient(new MemoryStorageAdapter());
  const account = await api.post("/accounts", {
    name: "Карта", balance: "5000", currency: "RUB", type: "DEBIT_CARD"
  });
  return {
    api, account,
    loan: { name: "Ипотека", kind: "LOAN", balance: "1200", minPayment: "1200",
      dueDay: "31", paymentAccountId: account.id }
  };
}

it("stops a current loan after its last scheduled payment and restores goal capacity", async () => {
  const { api, loan } = await setup();
  await api.post("/debts", loan);
  const base = await api.get("/what-if");
  const projection = simulate(base, cash);
  expect(projection.pathAfter[1]).toBe(3700);
  expect(projection.pathAfter[12]).toBe(3700);
  const { goals } = simulate({
    ...base, avgIncome: 1200, goals: [{ id: "g", title: "Test", saved: 0, target: 2400, monthly: 1200 }]
  }, { ...cash, amount: 1200, mode: "credit", months: 2 });
  expect(goals[0]).toMatchObject({ before: 3, after: 4 });
});

it("accounts for a partial payment and the smaller final instalment across New Year", async () => {
  const { api, account, loan } = await setup();
  const debt = await api.post("/debts", { ...loan, balance: "2700" });
  await api.post("/debts/pay", { id: debt.id, accountId: account.id, amount: "400" });
  const base = await api.get("/what-if");
  expect(base.debtPayments).toBe(800);
  expect(simulate(base, cash).pathBefore.slice(0, 5)).toEqual([4600, 3800, 2600, 2300, 2300]);
  const current = (await api.get("/debts")).liabilities[0];
  expect(estimatedPayoffDate(current, new Date(), 0)?.toISOString().slice(0, 10)).toBe("2027-02-28");
});

it("keeps manual debt events in the payment account filter, with currency conversion", async () => {
  const { api, loan } = await setup();
  await api.post("/debts", { ...loan, currency: "USD", balance: "100", minPayment: "100" });
  const { events, warnings } = await api.get("/forecast");
  const options = forecastFilterOptions(events);
  expect(options.accountLabels.get(options.accounts[0])).toBe("Карта");
  expect(filterForecastEvents(events, { account: options.accounts[0], category: "" }))
    .toMatchObject([{ amount: 9000 }]);
  expect(warnings.find(row => row.id === "negative-balance")?.description.replace(/\s/g,""))
    .toContain("4000");
  expect(simulate(await api.get("/what-if"), cash).pathBefore[12]).toBe(-4000);
});

it("keeps identically named accounts distinct in the forecast", async () => {
  const { api, loan, account } = await setup();
  const other = await api.post("/accounts", {
    name: "Карта", balance: "50", currency: "USD", type: "DEBIT_CARD"
  });
  await api.post("/debts", loan);
  await api.post("/debts", { ...loan, name: "Другой", paymentAccountId: other.id,
    balance: "10", minPayment: "10", currency: "USD" });
  const { events } = await api.get("/forecast");
  const options = forecastFilterOptions(events);
  expect(options.accounts.map(key => options.accountLabels.get(key))).toEqual(["Карта · RUB", "Карта · USD"]);
  for (const [index, id] of [account.id, other.id].entries()) {
    expect(filterForecastEvents(events, { account: options.accounts[index], category: "" }))
      .toMatchObject([{ accountId: id, amount: index ? 900 : 1200 }]);
  }
});

it.each([{ dueDay: "" }, { minPayment: "" }, { minPayment: "0" }, { dueDay: "32" }])(
  "refuses incomplete automatic payments %o", async (missing) => {
    const { api, loan } = await setup();
    await expect(api.post("/debts", { ...loan, autoPay: "true", ...missing })).rejects.toThrow();
    expect((await api.get("/debts")).liabilities).toHaveLength(0);
  }
);
