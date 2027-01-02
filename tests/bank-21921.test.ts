import { expect, it } from "vitest";
import { parseBankNotification } from "@/lib/bank/notification-parse";
import { parseStored } from "@/lib/bank/suggestions";

const parse = (text: string, title = "Банк") => parseBankNotification({
  package: "test.bank", app: "Bank", title, text, at: Date.UTC(2027, 0, 1)
});

const pending = [
  "на исполнении", "принят в работу", "обрабатываю", "в очереди", "принят к исполнению",
  "в процессе", "на проверке", "принята в работу", "обрабатывается", "в обработке",
  "направлен на согласование", "отправлен на проверку", "принят на рассмотрение",
  "передан в банк на исполнение", "принят к обработке", "принята банком на проверку",
  "в работе", "исполняется", "выполняется", "рассматривается",
  "ожидает исполнения", "на рассмотрении", "queued", "pending"
];
const rewards = [
  "Бонусы за покупку обрабатываются", "Начисление бонусов в процессе",
  "Кэшбэк обрабатывается", "Баллы за оплату на проверке", "Бонусы: 50",
  "Кешбэк 25 ₽ за покупку в обработке", "Cashback pending", "Начисление баллов ожидает проверки"
];

it.each(pending)("rejects an incomplete event even after a reward (%s)", status => {
  for (const kind of ["Платёж", "Оплата", "Списание", "Перевод", "Возврат"]) {
    expect(parse(kind + " 300 ₽ " + status)).toBeNull();
    for (const extra of rewards) {
      for (const sep of [". ", "; ", ", ", " "]) {
        const text = "Покупка 250 ₽. " + extra + sep + kind + " " + status;
        expect(parse(text), text).toBeNull();
        const reversed = "Покупка 250 ₽. " + extra + sep + status + " " + kind;
        expect(parse(reversed), reversed).toBeNull();
      }
    }
  }
});

it.each(rewards)("keeps the posted principal and isolates its reward (%s)", extra => {
  for (const sep of [". ", "; ", ", ", " "]) {
    const text = "Покупка 250 ₽ выполнена" + sep + extra;
    expect(parse(text), text).toMatchObject({ type: "EXPENSE", amount: 250, review: true });
    expect(parse(extra, "Оплата 250 ₽")).toMatchObject({ type: "EXPENSE", amount: 250 });
    for (const stop of ["Код 1234", "Платёж отменён", "Операция отклонена", "Не списано 250 ₽"]) {
      expect(parse(text + ". " + stop)).toBeNull();
    }
  }
});

it("preserves standalone cashback and requires review for old queued payments", () => {
  expect(parse("Кэшбэк 25 ₽ зачислен")).toMatchObject({ type: "INCOME", amount: 25 });
  expect(parse("Кэшбэк 25 ₽ в очереди")).toBeNull();
  const old = { ...parse("Платёж 300 ₽"), parserVersion: 20, source: "Платёж 300 ₽ в очереди" };
  expect(parseStored(JSON.stringify([old]))[0].review).toBe(true);
});
