import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { familyPicture } from "@/lib/family/family";
import { goalDeadline, goalTotals } from "@/lib/goal-pace";
import { recomputeGoal } from "@/lib/api/local/state";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { holdingProfit, summarizeLots } from "@/lib/investments/lots";
import { monthCashback, bestReward } from "@/lib/cashback/cashback";

const month = "2026-07";
const date = month + "-12";
const member = (id: string) => ({ id, name: id, color: "#555555" });
const members = ["a", "b", "c"].map(member);
const bill = { type: "EXPENSE", amount: 100, date, memberId: "a", shared: true };

it("делит общий счёт до копейки и не оставляет долг после расчёта", () => {
  const view = familyPicture(members, [bill], [], month);
  expect(view.perMember.map((row) => row.sharedShare)).toEqual([33.34, 33.33, 33.33]);
  expect(view.balances.map((row) => row.balance)).toEqual([66.66, -33.33, -33.33]);
  const settled = view.debts.map((d, i) => ({ ...d, id: String(i), date }));
  const after = familyPicture([...members].reverse(), [bill], settled, month);
  expect(after.balances.every((row) => row.balance === 0)).toBe(true);
});

it("при множестве небольших трат распределяет месячную сумму и учитывает дату вступления", () => {
  const tiny = { ...bill, amount: 0.01 };
  const rows = [tiny, tiny, tiny, { ...bill, date: month + "-01" }];
  const people = [members[1], { ...members[2], since: date }, members[0]];
  expect(familyPicture(people, rows, [], month).perMember.map((row) => row.total)).toEqual([
    50.01, 0.01, 50.01
  ]);
});

const rule = { id: "x", accountId: "x", categoryId: "g", month, percent: 10, limit: 100 };
const spend = {
  id: "a",
  accountId: "unrewarded",
  categoryId: "g",
  category: "Еда",
  date,
  amount: 1000
};
it("не обещает один лимит кэшбэка несколько раз", () => {
  const view = monthCashback([rule], [spend, { ...spend, id: "b" }], month);
  expect(view.missed).toBe(100);
  expect(view.remainingLimits?.x).toBe(100);
  expect(rule.limit).toBe(100);
});

it("не обещает уже заработанный кэшбэк за другую покупку", () => {
  const view = monthCashback(
    [rule],
    [spend, { ...spend, id: "b", accountId: "x", date: month + "-28" }],
    month
  );
  expect(view.earned).toBe(100);
  expect(view.missed).toBe(0);
  expect(view.remainingLimits?.x).toBe(0);
});

it("сравнивает реальный возврат с учётом лимита и базового тарифа", () => {
  const rules = [
    { ...rule, limit: 2 },
    { ...rule, id: "y", accountId: "y", percent: 4, categoryId: "*" }
  ];
  expect(bestReward(rules, "g", month, 1000, "")?.rule.id).toBe("y");
  const view = monthCashback(rules, [{ ...spend, accountId: "x" }], month);
  expect(view.earned).toBe(2);
  expect(view.missed).toBe(38);
  expect(view.missedTop[0].bestAccountId).toBe("y");
});

it("сверхплановые деньги одной цели не закрывают другую", () => {
  expect(
    goalTotals([
      { currentAmount: 160, targetAmount: 100 },
      { currentAmount: 40, targetAmount: 100 }
    ])
  ).toEqual({ saved: 200, target: 200, funded: 140, left: 60, share: 0.7 });
});
it("не округляет взнос 3 рубля до 4 из-за двоичных дробей", () => {
  expect(
    recomputeGoal({
      id: "g",
      title: "Цель",
      currentAmount: 1.4,
      targetAmount: 4.4,
      deadline: "2020-01-01"
    }).monthlyContribution
  ).toBe(3);
  expect(goalDeadline("2026-08-01T00:00:00.000Z").getDate()).toBe(1);
});

const lots = [
  { date, quantity: 9999, price: 100 },
  { date: month + "-13", quantity: 1, price: 100.3 }
];
it("считает чистую прибыль по лотам, не включая НКД и не округляя среднюю заранее", () => {
  expect(holdingProfit({ quantity: 10000, averageBuyPrice: 100, lots }, 102, 1)).toBe(9999.7);
  expect(summarizeLots([{ date, quantity: 1, price: 8.165 }]).totalCost).toBe(8.17);
});
it("вложено, прибыль продажи и отмена согласованы для большой позиции", async () => {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  await api.post("/investments", {
    action: "addPosition",
    ticker: "SBER",
    quantity: "10000",
    averageBuyPrice: "100",
    lots: JSON.stringify(lots)
  });
  expect((await api.get("/investments")).totals?.invested).toBe(1000000.3);
  const event = await api.post("/investments/events", {
    type: "SELL",
    ticker: "SBER",
    quantity: 10000,
    sellPrice: 101,
    fee: 10
  });
  expect((await api.get("/investments")).totals?.realized).toBe(9989.7);
  await api.delete(`/investments/events?id=${event.id}`);
  const after = await api.get("/investments");
  expect(after.totals?.invested).toBe(1000000.3);
  expect(after.totals?.realized).toBe(0);
});

it("проверяет вкладки до публикации и не обновляет Next.js без явной смены версии", () => {
  const release = readFileSync(".github/workflows/desktop-release.yml", "utf8");
  const test = release.indexOf("uses: ./.github/actions/test-webview");
  expect(test).toBeGreaterThan(release.indexOf("Build Tauri Windows bundle"));
  expect(test).toBeLessThan(release.indexOf("Publish GitHub Release"));
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  expect(pkg.dependencies.next).toMatch(/^\d+\.\d+\.\d+$/);
});
