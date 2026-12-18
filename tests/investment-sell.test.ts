import { describe, expect, it } from "vitest";

import { LocalApiClient } from "@/lib/api/LocalApiClient";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";

// Recording a sale used to touch the tax ledger and nothing else: the shares
// stayed in the portfolio, the money arrived nowhere, and the same gain was
// counted both as realized and as still-to-come in "if you sold today".
async function withPosition() {
  const api = new LocalApiClient(new MemoryStorageAdapter());
  const account = await api.post("/accounts", {
    name: "Брокерский",
    type: "BROKERAGE",
    balance: "0"
  });
  await api.post("/investments", {
    action: "addPosition",
    ticker: "SBER",
    quantity: "100",
    averageBuyPrice: "250",
    lots: JSON.stringify([
      { date: "2024-01-10", quantity: 60, price: 200 },
      { date: "2025-06-01", quantity: 40, price: 325 }
    ])
  });
  return { api, accountId: account.id };
}

describe("recording a sale", () => {
  it.each([
    ["0", "300"],
    ["10", "0"],
    ["10", "NaN"],
    ["-1", "300"]
  ])("rejects quantity %s and price %s before touching lots", async (quantity, sellPrice) => {
    const { api, accountId } = await withPosition();
    const sale = { type: "SELL", ticker: "SBER", accountId, quantity, sellPrice };
    await expect(api.post("/investments/events", sale)).rejects.toThrow();
    expect((await api.get("/investments/events")).events).toEqual([]);
    expect((await api.get("/backup")).investments.portfolio[0].quantity).toBe(100);
    expect((await api.get("/accounts")).totalBalance).toBe(0);
  });

  it("does not remove shares when the fee consumes the full payout", async () => {
    const { api, accountId } = await withPosition();
    const sale = { type: "SELL", ticker: "SBER", accountId, quantity: 1, sellPrice: 300, fee: 300 };
    await expect(api.post("/investments/events", sale)).rejects.toThrow();
    expect((await api.get("/backup")).investments.portfolio[0].quantity).toBe(100);
    expect((await api.get("/investments/events")).events).toEqual([]);
  });

  it("converts FIFO cost and portfolio totals when the base is USD", async () => {
    const { api, accountId } = await withPosition();
    await api.post("/fx", { rates: { USD: 100 } });
    await api.put("/settings", { currency: "USD" });
    const sale = await api.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      accountId,
      quantity: 10,
      sellPrice: 3
    });
    expect(sale.buyPrice).toBe(2);
    expect((await api.get("/accounts")).accounts[0].balance).toBe(3000);
    const page = await api.get("/investments");
    expect(page.totals?.realized).toBe(10);
    expect(page.totals?.invested).toBeCloseTo(230, 2);
  });

  it("takes the shares out of the portfolio, oldest purchases first", async () => {
    const { api } = await withPosition();

    await api.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      quantity: "70",
      sellPrice: "300",
      buyPrice: "250",
      fee: "0",
      date: "2026-08-01"
    });

    const data = await api.get("/investments");
    const position = data.portfolio.find((row) => row.ticker === "SBER");
    expect(position?.quantity).toBe(30);
    // 60 from the 2024 lot and 10 from the 2025 one — what is left is the rest
    // of the newer purchase.
    expect(position?.lots).toEqual([{ date: "2025-06-01", quantity: 30, price: 325 }]);
  });

  it("empties the position when everything is sold", async () => {
    const { api } = await withPosition();

    await api.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      quantity: "100",
      sellPrice: "300",
      buyPrice: "250",
      fee: "0",
      date: "2026-08-01"
    });

    const data = await api.get("/investments");
    expect(data.portfolio.find((row) => row.ticker === "SBER")).toBeUndefined();
  });

  it("refuses to sell more than is held", async () => {
    const { api } = await withPosition();

    await expect(
      api.post("/investments/events", {
        type: "SELL",
        ticker: "SBER",
        quantity: "150",
        sellPrice: "300",
        buyPrice: "250",
        date: "2026-08-01"
      })
    ).rejects.toThrow(/продать больше нельзя/i);
  });

  it("puts the proceeds on the account that was named", async () => {
    const { api, accountId } = await withPosition();

    await api.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      quantity: "10",
      sellPrice: "300",
      buyPrice: "250",
      fee: "50",
      accountId,
      date: "2026-08-01"
    });

    const accounts = await api.get("/accounts");
    // 10 × 300 − 50 of commission.
    expect(accounts.accounts.find((item) => item.id === accountId)?.balance).toBe(2_950);

    const ledger = await api.get("/transactions?limit=all");
    expect(ledger.transactions.some((row) => row.description === "Продажа SBER")).toBe(true);
    expect(ledger.transactions.find(row => row.description === "Продажа SBER")?.investmentSale).toBe(true);
    expect(ledger.totals?.income).toBe(0);
    expect((await api.get("/transactions?type=INCOME")).transactions).toHaveLength(0);
  });

  it("re-prices what is left from the purchases it still stands on", async () => {
    const { api } = await withPosition();

    // 60 bought at 200 and 40 at 325 average out to 250. Selling the 60 oldest
    // leaves shares that cost 325 apiece — carrying 250 forward reported a
    // profit of 75 a share that nobody ever earned.
    await api.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      quantity: "60",
      sellPrice: "300",
      buyPrice: "200",
      fee: "0",
      date: "2026-08-01"
    });

    const data = await api.get("/investments");
    const position = data.portfolio.find((row) => row.ticker === "SBER");
    expect(position?.averageBuyPrice).toBe(325);
  });
});

describe("deleting a sale", () => {
  const soldEverything = async () => {
    const { api, accountId } = await withPosition();
    await api.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      quantity: "100",
      sellPrice: "300",
      buyPrice: "250",
      fee: "0",
      accountId,
      date: "2026-08-01"
    });
    return { api, accountId };
  };

  it("rejects independent deletion of a linked sale credit", async () => {
    const { api } = await soldEverything();
    const [event] = (await api.get("/investments/events")).events;
    const id = event.soldFrom?.transactionId;
    expect(id).toBeTruthy();
    await expect(api.delete(`/transactions?id=${id}`)).rejects.toThrow();
    expect((await api.get("/investments/events")).events).toHaveLength(1);
  });

  it("puts the shares back and takes the money away again", async () => {
    const { api, accountId } = await soldEverything();
    const [event] = (await api.get("/investments/events")).events;

    await api.delete(`/investments/events?id=${event.id}`);

    const data = await api.get("/investments");
    const position = data.portfolio.find((row) => row.ticker === "SBER");
    expect(position?.quantity).toBe(100);
    expect(position?.averageBuyPrice).toBe(250);
    expect(position?.lots).toEqual([
      { date: "2024-01-10", quantity: 60, price: 200 },
      { date: "2025-06-01", quantity: 40, price: 325 }
    ]);

    const accounts = await api.get("/accounts");
    expect(accounts.accounts.find((item) => item.id === accountId)?.balance).toBe(0);
    const ledger = await api.get("/transactions?limit=all");
    expect(ledger.transactions.some((row) => row.description === "Продажа SBER")).toBe(false);
  });

  it("puts back only what it took, when part of the position was sold", async () => {
    const { api } = await withPosition();
    await api.post("/investments/events", {
      type: "SELL",
      ticker: "SBER",
      quantity: "70",
      sellPrice: "300",
      buyPrice: "250",
      fee: "0",
      date: "2026-08-01"
    });
    const [event] = (await api.get("/investments/events")).events;

    await api.delete(`/investments/events?id=${event.id}`);

    const data = await api.get("/investments");
    const position = data.portfolio.find((row) => row.ticker === "SBER");
    expect(position?.quantity).toBe(100);
    expect(position?.averageBuyPrice).toBe(250);
  });
});
