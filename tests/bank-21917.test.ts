import { describe, expect, it } from "vitest";
import { parseBankNotification } from "@/lib/bank/notification-parse";
import { parseStored } from "@/lib/bank/suggestions";

const at = new Date(2026, 1, 7, 12).getTime();
const parse = (text: string, time = at) => parseBankNotification({
  app: "Bank", package: "test.bank", title: "Банк", text, at: time
});

describe("Проверка уведомлений 2.19.17", () => {
  it.each([
    "Оплата 10 ₽ аннулирована", "Автоплатеж 500 ₽ через неделю",
    "Оплата 500 ₽. Нужно подтвердить", "Для оплаты 500 ₽ требуется подтверждение",
    "Платёж 100 ₽ через час", "Покупка 100 ₽. Подтвердить?",
    "Payment 120 RUB reversed", "Перевод 300 ₽ запланирован"
  ])("не предлагает неисполненную операцию %s", text => expect(parse(text)).toBeNull());

  it.each([
    "Покупка 10:00:00-1 000 ₽", "Покупка 10:00:00-1 200 ₽",
    "Покупка 2026-02-07T10:00-1200 ₽", "Покупка 2026-02-07T10:00:00-1200 ₽"
  ])("не теряет разряды %s", text => {
    const item = parse(text);
    expect(item).toMatchObject({ type: "EXPENSE", amount: text.includes("1 000") ? 1000 : 1200, review: true });
    expect(item?.alternateAmount).not.toBe(0);
  });

  it.each(["Возврат на карту", "Частичный возврат на сумму", "Возврат на карту *1234 на сумму"])(
    "выбирает сумму возврата %s", phrase => {
      expect(parse("Покупка 1200 ₽. " + phrase + " 300 ₽")).toMatchObject({ type: "INCOME", amount: 300, review: true });
    }
  );
  it.each(["баллами", "бонусами", "в баллах"])("возврат %s не доход", kind => {
    expect(parse("Покупка 250 ₽. Возврат 15 ₽ " + kind)).toMatchObject({ type: "EXPENSE", amount: 250, review: true });
    expect(parse("Возврат 15 ₽ " + kind)).toBeNull();
  });
  it("различает отправителя и назначение", () => {
    expect(parse("Перевод на карту 1000 ₽ от Анны")).toMatchObject({ type: "INCOME", amount: 1000 });
    expect(parse("Перевод на карту 1000 ₽ по договору от Анны")).toMatchObject({ type: "EXPENSE" });
  });
  it("не путает краткую дату с ценой, учитывает границу года", () => {
    expect(parse("Покупка 05.02 450 ₽")).toMatchObject({ date: "2026-02-05", review: true });
    expect(parse("Покупка 06.02.26 450 ₽")).toMatchObject({ date: "2026-02-06", review: true });
    expect(parse("Покупка 31.12 450 ₽", new Date(2026, 0, 1).getTime())).toMatchObject({ date: "2025-12-31", review: true });
    expect(parse("Покупка 31.12 450 ₽")).toMatchObject({ date: "2025-12-31", review: true });
    expect(parse("Покупка 05.02 ₽")).toMatchObject({ amount: 5.02, review: false });
  });
  it("перепроверяет старые рискованные предложения", () => {
    const item = { ...parse("Покупка 250 ₽"), parserVersion: 16, source: "Оплата 250 ₽ аннулирована" };
    expect(parseStored(JSON.stringify([item]))[0].review).toBe(true);
  });
});
