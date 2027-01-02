import { expect, it } from "vitest";
import { parseBankNotification } from "@/lib/bank/notification-parse";
import { parseStored } from "@/lib/bank/suggestions";

const parse = (text: string) => parseBankNotification({
  package: "test.bank", app: "Bank", title: "Банк", text, at: Date.UTC(2026, 6, 12, 12)
});

it.each([
  "Платёж 300 ₽ обрабатывается", "Оплата 300 ₽ обрабатывается банком",
  "Перевод 300 ₽ принят в обработку", "Возврат 300 ₽ обрабатывается",
  "Payment 300 RUB is being processed", "Processing payment 300 RUB"
])("не предлагает незавершённую операцию %s", text => expect(parse(text)).toBeNull());

it.each(["Бонусы: 50", "Баллы начислим завтра", "Возможен частичный возврат 15 ₽"])(
  "проверяет статус после сообщения о поощрении %s", extra => {
    const text = "Покупка 250 ₽. " + extra;
    expect(parse(text)).toMatchObject({ amount: 250, type: "EXPENSE" });
    for (const status of ["Платёж на проверке", "Оплата обрабатывается", "Операция в обработке",
      "Платёж не подтверждён", "Списание запланировано", "Перевод приостановлен", "Payment pending",
      "Платёж будет списан завтра", "Завтра автоплатёж 100 ₽", "Операция отменена"]) {
      expect(parse(text + ". " + status), status).toBeNull();
    }
  });

it("просит проверить старое предложение, но сохраняет завершённый платёж", () => {
  const payment = parse("Платёж 300 ₽ обработан банком");
  expect(payment).toMatchObject({ amount: 300, type: "EXPENSE" });
  const old = { ...payment, parserVersion: 18, source: "Платёж 300 ₽ обрабатывается банком" };
  expect(parseStored(JSON.stringify([old]))[0].review).toBe(true);
});
