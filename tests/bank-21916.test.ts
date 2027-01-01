import { expect, it } from "vitest";
import { parseBankNotification } from "@/lib/bank/notification-parse";
import { BANK_LIMIT, mergeSuggestions } from "@/lib/bank/suggestions";

const at = new Date(2026, 1, 7, 12).getTime();
const parse = (text: string, nativeKey = "a") =>
  parseBankNotification({ title: "Банк", app: "Bank", package: "test.bank", text, at, nativeKey });

it.each(["ПИН 4532", "CVC2 999", "код 7895", "O‌TP 1234", "на рассмотрении", "не был одобрен", "в ожидании", "холд", "завтра"])(
  "drops sensitive or unsettled notices with %s", suffix => {
    expect(parse("Оплата 124 ₽ " + suffix)).toBeNull();
  }
);

it("handles grouping, split rubles and kopecks, discounts and fees", () => {
  for (const sep of [" ", " ", " ", " ", "’", "'", "​"]) {
    for (let n = 0; n < 100; n++) {
      const ending = n % 10 === 1 && n !== 11 ? "копейка" : "копеек";
      expect(parse("Покупка 2" + sep + "300 ₽ " + n + " " + ending + ". Баланс 99 ₽")?.amount)
        .toBe((230000 + n) / 100);
    }
  }
  expect(parse("Комиссия 12 ₽. Покупка 550 ₽. Кешбэк 4 ₽")).toMatchObject({ amount: 550, review: true });
  expect(parse("Покупка 100 ₽. Частичный возврат 15 ₽")).toMatchObject({ amount: 15, type: "INCOME" });
});

it("distinguishes posted date, transfers and phone numbers", () => {
  expect(parse("Покупка 05.02.2026 125 ₽")).toMatchObject({ date: "2026-02-05", review: true });
  expect(parse("Перевод по СБП +500 ₽")).toMatchObject({ type: "INCOME" });
  expect(parse("Перевод на +7 900 000 00 00. Сумма 500 ₽")).toMatchObject({ type: "EXPENSE" });
  expect(parse("Снятие наличных 400 ₽")).toMatchObject({ possibleTransfer: true, review: true });
});

it("retains separate equal purchases, flags repeats and never evicts older pending records", () => {
  const a = parse("Покупка 250 ₽", "a")!;
  const b = parse("Покупка 250 ₽", "b")!;
  expect(mergeSuggestions([a], [a, b], at)).toHaveLength(2);
  expect(mergeSuggestions([], [a, b], at, [a.id, "seen:" + a.fingerprint]))
    .toMatchObject([{ id: b.id, review: true }]);
  const pending = Array.from({ length: BANK_LIMIT }, (_, n) => ({ ...a, id: String(n), at: at - n }));
  expect(mergeSuggestions(pending, [b], at).map(row => row.id)).toEqual(pending.map(row => row.id));
});
