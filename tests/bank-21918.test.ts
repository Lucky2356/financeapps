import { describe, expect, it } from "vitest";
import { parseBankNotification } from "@/lib/bank/notification-parse";
import { parseStored } from "@/lib/bank/suggestions";

const note = (text: string) => ({
  package: "test.bank", app: "Bank", title: "Банк", text, at: Date.UTC(2026, 6, 12, 12)
});
const parse = (text: string) => parseBankNotification(note(text));

describe("банковские уведомления 2.19.18", () => {
  it.each([
    "Завтра автоплатёж 500 ₽", "Завтра списание 250 ₽", "Завтра с карты спишется платёж 100 ₽",
    "Ошибка оплаты 100 ₽", "Ошибка при выполнении перевода 400 ₽", "Оплата 50 ₽: ошибка",
    "Payment error 50 RUB", "Tomorrow payment 600 RUB", "Возможен частичный возврат на сумму 15 ₽"
  ])("неисполненная операция %s", text => expect(parse(text)).toBeNull());

  it.each(["Баллы зачислим через неделю", "Бонусы: 50", "Бонусы начислим завтра",
    "Возможен частичный возврат на сумму 15 ₽", "Возможен возврат 15 ₽", "Возможен возврат на карту 15 ₽"])(
    "сохраняет покупку отдельно от дополнительного сообщения %s", suffix => {
      expect(parse("Покупка 250 ₽. " + suffix)).toMatchObject({ type: "EXPENSE", amount: 250 });
    });
  it("предложение бонусов не скрывает отмену или секрет", () => {
    expect(parse("Покупка 150 ₽. Бонусы: 50. Операция отменена")).toBeNull();
    expect(parse("Покупка 100 ₽. Бонусы: 50. Платёж не завершён")).toBeNull();
    expect(parse("Покупка 150 ₽. Бонусы: 50. Код 1234")).toBeNull();
    expect(parse("Возврат 15 ₽ баллами")).toBeNull();
  });
  it("не теряет миллионы после временной метки", () => {
    expect(parse("Покупка 10:00:00-12 500 000 ₽")).toMatchObject({
      amount: 12500000, alternateAmount: 500000, review: true
    });
  });
  it.each([1, 2, 9, 10, 11, 12, 13, 14, 15, 30, 100])("учитывает все разряды суммы %i тыс.", n => {
    for (const tail of ["000", "500"]) {
      const expected = n * 1000 + Number(tail);
      expect(parse("Покупка 10:00:00-" + n + " " + tail + " ₽")?.amount).toBe(expected);
      expect(parse("Зачисление 10:00:00+" + n + " " + tail + " ₽")?.amount).toBe(expected);
    }
  });
  it("старые ошибочные уведомления нельзя принять в одно нажатие", () => {
    const stored = { ...parse("Оплата 500 ₽"), parserVersion: 17, source: "Завтра автоплатёж 500 ₽" };
    expect(parseStored(JSON.stringify([stored]))[0].review).toBe(true);
  });
});
