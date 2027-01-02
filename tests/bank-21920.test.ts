import { expect, it } from "vitest";
import { parseBankNotification } from "@/lib/bank/notification-parse";
import { parseStored } from "@/lib/bank/suggestions";

const parse = (text: string) => parseBankNotification({
  package: "test.bank", app: "Bank", title: "Банк", text, at: Date.UTC(2027, 0, 1)
});

it.each(["в процессе", "обрабатываем", "в процессе обработки", "обрабатывается", "на проверке", "in progress"])(
  "recognizes pending payments before and after extras (%s)", status => {
    for (const kind of ["Платёж", "Оплата", "Перевод", "Возврат"]) {
      expect(parse(kind + " 300 ₽ " + status)).toBeNull();
    }
    for (const extra of ["Бонусы: 50", "Баллы начислим завтра", "Возможен частичный возврат 15 ₽"]) {
      for (const sep of [". ", "; ", ", ", " "]) {
        expect(parse("Покупка 250 ₽. " + extra + sep + "Платёж " + status)).toBeNull();
      }
    }
  });

it.each(["Бонусы обрабатываются", "Баллы в процессе начисления", "Бонусы на проверке", "Баллы в обработке"])(
  "separates the reward status from the payment (%s)", extra => {
    const text = "Покупка 250 ₽ выполнена. " + extra;
    expect(parse(text)).toMatchObject({ amount: 250, type: "EXPENSE" });
    expect(parse(text + ". Платёж в процессе")).toBeNull();
    expect(parse(text + ". Возврат 250 ₽ обрабатывается")).toBeNull();
    expect(parse(text + ". Операция отменена")).toBeNull();
  });

it("flags a pending suggestion saved by v19 for review", () => {
  const old = { ...parse("Платёж 300 ₽"), parserVersion: 19, source: "Платёж 300 ₽ в процессе" };
  expect(parseStored(JSON.stringify([old]))[0].review).toBe(true);
});
