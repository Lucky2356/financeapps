import { afterEach, expect, it, vi } from "vitest";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { interestSchedule } from "@/lib/accounts/interest";
import { balanceHistory, monthsBack } from "@/lib/accounts/balance-history";
import { buildNetWorthTrend } from "@/lib/net-worth";
import { mergeBooks } from "@/lib/sync/merge";
import { simulate } from "@/lib/whatif/simulate";
import { CashflowForecastService } from "@/services/CashflowForecastService";
import { createInitialState, type LocalState } from "@/lib/api/local/state";
import { archiveAccount, balanceHistoryPage, upsertAccount } from "@/lib/api/local/ledger";
import { forecastPage, whatIfBase } from "@/lib/api/local/overview";
import { addRealizedEvent, undoSale } from "@/lib/api/local/investment-sales";
import type { RecurringTransactionRow } from "@/types/finance";

const client = () => new LocalApiClient(new MemoryStorageAdapter());
const purchase = (api: LocalApiClient, lots: [number, number][]) =>
  api.post("/investments", { ticker: "SBER", action: "purchase", expectedQuantity: 0,
    lots: JSON.stringify(lots.map(([day, price]) => ({ date: "2025-01-0" + day, quantity: 1, price }))) });
const sale = { ticker: "SBER", type: "SELL", date: "2025-01-04", quantity: 1, sellPrice: 150 };
afterEach(() => { vi.useRealTimers(); });

it("replays sales against both purchases of a new ticker", async () => {
  const a = client(), b = client();
  const base = await a.get("/backup");
  await purchase(a, [[1,100]]);
  await purchase(b, [[2,200]]);
  await b.post("/investments/events", sale);
  const x = await a.get("/backup"), y = await b.get("/backup");
  for (const [left, right] of [[x,y],[y,x]]) {
    const merged = mergeBooks(base, left, right).state as LocalState;
    expect(merged.realizedInvestmentEvents[0].buyPrice).toBe(100);
    expect(merged.investments.portfolio[0].averageBuyPrice).toBe(200);
  }
});

it("undo of a concurrent same-day sale uses the replay order", async () => {
  const a = client();
  await purchase(a, [[1,100],[2,200],[3,300]]);
  const base = await a.get("/backup") as LocalState;
  const x = structuredClone(base), y = structuredClone(base);
  addRealizedEvent(x, sale).id = "A";
  addRealizedEvent(y, sale).id = "B";
  for (const [left,right] of [[x,y],[y,x]]) {
    const merged = mergeBooks(base,left,right).state as LocalState;
    undoSale(merged,merged.realizedInvestmentEvents.find(e=>e.id==="A")!);
    expect(merged.realizedInvestmentEvents.find(e=>e.id==="B")!.buyPrice).toBe(100);
    expect(merged.investments.portfolio[0].lots?.map(l=>l.price)).toEqual([200,300]);
  }
});

it("editing the remaining purchase date recomputes earlier sale costs", async () => {
  const a = client();
  await purchase(a, [[2,200],[3,300]]);
  await a.post("/investments/events",sale);
  await a.post("/investments",{ticker:"SBER",lots:JSON.stringify([{date:"2025-01-01",price:300,quantity:1}])});
  expect((await a.get("/investments/events")).events[0].buyPrice).toBe(300);
  expect((await a.get("/backup")).investments.portfolio[0].averageBuyPrice).toBe(200);
});

it("reallocates capped payments on deletion and restore", async () => {
  const a = client();
  const {id:accountId} = await a.post("/accounts",{name:"Card",balance:2000});
  await a.post("/debts",{name:"Debt",kind:"LOAN",originalAmount:1000,balance:1000,minPayment:100});
  const debt = async () => (await a.get("/debts")).liabilities[0];
  const {id} = await debt();
  await a.post("/debts/pay",{id,accountId,amount:700});
  await a.post("/debts/pay",{id,accountId,amount:500});
  const {transactions} = await a.get("/transactions?period=all");
  const first = transactions.find(t => t.amount === 700)!;
  const second = transactions.find(t => t.amount === 500)!;
  await a.delete(`/transactions?id=${first.id}`);
  expect((await debt()).balance).toBe(500);
  await a.post("/trash",{action:"restore",ids:(await a.get("/trash")).entries.map(e=>e.id)});
  expect((await debt()).balance).toBe(0);
  await a.delete(`/transactions?id=${second.id}`);
  expect((await debt()).balance).toBe(300);
});

it("preserves prior months when archiving a funded account",()=>{
  vi.useFakeTimers({toFake:["Date"]}); vi.setSystemTime(new Date(2026,1,7,12));
  const s=createInitialState();
  const a=upsertAccount(s,{name:"A",balance:1000},"POST");
  const b=upsertAccount(s,{name:"B",balance:0},"POST");
  archiveAccount(s,{id:a.id,expectedBalance:1000,destination:b.id});
  expect(balanceHistoryPage(s,["2026-01","2026-02"]).total).toEqual([1000,1000]);
});

const recurring: RecurringTransactionRow = {id:"salary",amount:50000,type:"INCOME",frequency:"MONTHLY",
  nextDate:"2026-01-01",description:"Salary",isActive:true,isDue:true,daysUntilNext:0,
  account:{id:"a",label:"A"},category:{id:"c",label:"salary",color:"#123456"}};
it.each([["CASH",50100],["BROKERAGE",0]] as const)("excludes overdue income and non-liquid credits for %s",(type,expected)=>{
  const data=new CashflowForecastService().build({source:"database",currency:"RUB",
    accounts:[{id:"a",name:"A",type,balance:100,currency:"RUB"}],goals:[],
    today:new Date(2026,1,1),horizonDays:1,recurringTransactions:[recurring]});
  expect(data.forecast30dBalance).toBe(expected);
});

it("amortizes in original currency before converting instalments",()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date(2026,1,1,12));
  const s=createInitialState();s.currency="USD";s.currencyRates={...s.currencyRates, USD:80,RUB:1};
  s.liabilities=[{id:"d",name:"Debt",balance:30003,originalAmount:30003,minPayment:10001,
    interestRate:0,dueDay:1,kind:"LOAN",currency:"RUB"}];
  expect(forecastPage(s).events.map(e=>e.amount)).toEqual([125.01,125.01,125.01]);
});

it("does not accumulate rounded-away full periods at maturity",()=>{
  expect(interestSchedule({id:"deposit",name:"D",balance:5,interestRate:1,
    interestCompounding:"MONTHLY",depositEndsOn:"2026-12-31"}, new Date(2026,0,1),365)).toEqual([]);
});

const scenario = {mode:"cash",from:"liquid",amount:0,months:1,ratePercent:0,downPayment:0} as const;
it("includes upcoming obligations even without automatic posting",()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date(2026,1,1,12));
  const s=createInitialState();
  const a=upsertAccount(s,{name:"A",balance:5000},"POST");
  s.recurringTransactions=[{...recurring,type:"EXPENSE",amount:1200,nextDate:"2026-02-07",account:{id:a.id,label:"A"}}];
  const r=simulate(whatIfBase(s),scenario);
  expect([r.available,r.pathBefore[1]]).toEqual([5000,3800]);
});

it("releases the budget of a completed goal",()=>{
  const base={...whatIfBase(createInitialState()),avgIncome:100,goals:[1,1000].map(target=>({
    id:String(target),title:"T",saved:0,monthly:100,target}))};
  expect(simulate(base,scenario).goals.map(g=>g.before)).toEqual([1,11]);
});

it("reconstructs monthly history and local net worth across calendar boundaries", () => {
  const months = monthsBack("2025-12", 60);
  const transactions = Array.from({ length: 10_000 }, (_, i) => ({
    date: `${months[(i * 13) % months.length]}-${i % 3 ? "01" : "28"}T00:00:00.000Z`,
    type: i % 4 ? "EXPENSE" : "INCOME",
    amount: ((i % 379) + 1) / 100
  }));
  transactions.push({ date: "2026-01-01", amount: 0.01, type: "INCOME" });
  const expected = (cutoff: string) => {
    let balance = 123456;
    for (const tx of transactions) {
      if (tx.date.slice(0, cutoff.length) > cutoff)
        balance += (tx.type === "INCOME" ? -1 : 1) * Math.round(tx.amount * 100);
    }
    return balance / 100;
  };
  const trend = buildNetWorthTrend({
    now: new Date(2025, 11, 12), monthsBack: months.length,
    currentNetWorth: 1234.56, transactions
  });
  expect(trend.map(p => p.value)).toEqual(months.map(expected));
  const through = "2025-12-11";
  const history = balanceHistory({
    months, through, goalsNow: 0, goalMovements: [],
    accounts: [{ id: "card", name: "Card", balance: 1234.56, type: "CASH", currency: "RUB" }],
    flows: transactions.map(tx => ({
      date: tx.date, accountId: "card", signed: tx.type === "INCOME" ? tx.amount : -tx.amount
    }))
  });
  expect(history.accounts[0].values).toEqual(months.map(m => expected(m === "2025-12" ? through : m)));
});

it("keeps all 30-day Android expenses even when the preview is full of income", () => {
  const data = new CashflowForecastService().build({
    source: "database", currency: "RUB", goals: [],
    accounts: [{ id: "a", name: "A", type: "CASH", balance: 0, currency: "RUB" }],
    today: new Date(2026, 0, 1),
    recurringTransactions: [
      ...Array.from({ length: 12 }, (_, i) => ({ ...recurring, id: "salary-" + i })),
      { ...recurring, id: "bill", type: "EXPENSE", nextDate: "2026-01-10", amount: 300 }
    ]
  });
  expect(data.upcomingEvents).toHaveLength(12);
  expect(data.reminderEvents?.map(e => e.amount)).toEqual([300]);
});
