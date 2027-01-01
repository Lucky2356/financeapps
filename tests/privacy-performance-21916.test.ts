import { describe, expect, it } from "vitest";
import { parseImportedAmount } from "@/services/import/CsvParsing";
import { evaluate } from "@/lib/sheet/formula";
import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import { transactionWindow, sortTransactions } from "@/lib/transactions/sort";
import { planReminders } from "@/lib/reminders/plan";

describe("2.19.16", () => {
  it("keeps accounting signs and rejects composite money fields", () => {
    expect(parseImportedAmount("(1 200,00 ₽)")).toBe(-1200);
    expect(parseImportedAmount("($120.00)")).toBe(-120);
    expect(parseImportedAmount("120,00 DR")).toBe(-120);
    for(const text of ["1 200 ₽ / 15 USD","5%","1 234,56 ₽ (комиссия 12 ₽)","100 - 200"]) expect(parseImportedAmount(text)).toBeNull();
  });
  it("rounds exact half cents after division and rejects extra arguments", () => {
    for(let i=1;i<=2000;i++){
      const n=2*i-1;
      expect(evaluate("=ROUND("+n+"/600*3;2)")).toEqual({ok:true,value:i/100});
    }
    expect(evaluate("=ROUND(-1/600*3;2)")).toEqual({ok:true,value:-0.01});
    expect(evaluate("=ABS(-5;20)")?.ok).toBe(false);
    expect(evaluate("=ROUND(100;2;3)")?.ok).toBe(false);
  });
  it("isolates provider settings on this device", async () => {
    const disk=new MemoryStorageAdapter();
    const app=new LocalApiClient(disk);
    await app.post("/settings",{aiApiKey:"test-marker",aiProvider:"openai"});
    expect((await app.get("/settings")).aiApiKey).toBe("test-marker");
    for(const key of await disk.keys()) if (!key.endsWith(":device")) expect(JSON.stringify(await disk.getItem(key))).not.toContain("test-marker");
    await app.post("/settings",{aiProvider:"anthropic"});
    expect((await app.get("/settings")).aiApiKey).toBe("");
  });
  it("keeps stable order on pages beyond row 200",()=>{
    const rows=Array.from({length:25000},(_,i)=>({date:"2026-01-01", amount:i*37%123,id:i}));
    for(const sort of ["amount-desc","amount-asc","date-desc"] as const){
      const win=transactionWindow<typeof rows[number]>(sort,220);
      for(const row of rows)win.add(row,row.amount);
      expect(win.page(200,20)).toEqual(sortTransactions(rows,sort,r=>r.amount).slice(200,220));
    }
  });
  it("reminds once about tomorrow after the morning time",()=>{
    const input={now:new Date(2026,0,2,14),payments:[{id:"a",title:"A",date:"2026-01-03",amount:10}],budgets:[],deposits:[],loggedToday:true,weekly:false,evening:false,once:{},money:String,t:String};
    const [item]=planReminders(input);
    expect(item.at).toBeGreaterThan(input.now.getTime());
    expect(planReminders({...input,now:new Date(2026,0,2,16),once:{[item.key]:item.at}})).toHaveLength(0);
  });
});
