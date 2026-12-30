import { describe, expect, it } from "vitest";

import { parseBankNotification, type BankNotification } from "@/lib/bank/notification-parse";
import {
  addHandled,
  alreadyRecorded,
  parseStored,
  pendingSuggestions,
  mergeSuggestions,
  resolveTarget
} from "@/lib/bank/suggestions";

// Уведомления банков: как они приходят на самом деле — пуши и SMS.

const at = new Date(2026, 9, 3, 12, 34).getTime();
const note = (title: string, text: string, app = "Банк"): BankNotification => ({
  package: "ru.bank",
  app,
  title,
  text,
  at
});

describe("уведомления банка", () => {
  it("старые подсказки с возможной ошибкой требуют ручной проверки", () => {
    const stored = ["Перевод. 500 RUB. от Ивана", "Покупка 12:45:10.123 500 ₽", "Покупка 500 ₽"]
      .map((source, i) => ({ id: String(i), amount: 500, type: "EXPENSE", source }));
    expect(parseStored(JSON.stringify(stored)).map(item => !!item.review)).toEqual([true, true, false]);
  });
  it.each(["12:45:10.123", "12:45:10,123", "2026-07-04T12:45:10.123Z", "12:45:10.123456"])(
    "не добавляет доли секунды к сумме %s", time => {
      expect(parseBankNotification(note("Банк", "Покупка " + time + " 500 ₽")))
        .toMatchObject({ amount: 500, type: "EXPENSE" });
      expect(parseBankNotification(note("Банк", "Покупка " + time + " ₽"))).toBeNull();
    });
  it.each([
    ["Перевод", "500 RUB. от Ивана"],
    ["Перевод 500 RUB", "от Ивана"],
    ["Перевод", "от Ивана 500 ₽"],
    ["Перевод", "12:45:10.123 500 RUB. от Ивана"]
  ])("заголовок и текст вместе определяют направление: %s %s", (title, text) => {
    expect(parseBankNotification(note(title, text))).toMatchObject({ amount: 500, type: "INCOME" });
  });
  it.each([
    "с вашей карты *1234 на вашу карту *5678",
    "с вашей карты •• 1234 на ваш счёт 5678",
    "со своего счёта ****1234 на свою карту *5678",
    "с моего счета 1234 на мою карту 5678"
  ])("пропускает переводы между своими картами и счетами: %s", text => {
    expect(parseBankNotification(note("Перевод", "500 ₽ " + text))).toBeNull();
  });
  it("не скрывает перевод с моей карты другому человеку", () => {
    expect(parseBankNotification(note("Перевод", "500 ₽ с моей карты *1234 на карту Ивана *5678")))
      .toMatchObject({ amount: 500, type: "EXPENSE" });
  });
  it("просит проверить несколько сумм, неоднозначное направление и перевод без адресата", () => {
    for (const text of ["Покупка 500 ₽ комиссия 30 ₽", "Списание 500 ₽. Пополнение 500 ₽", "Перевод 500 ₽"]) {
      expect(parseBankNotification(note("Банк", text))).toMatchObject({ review: true, source: "Банк. " + text });
    }
    expect(parseBankNotification(note("Банк", "Покупка 500 ₽. Баланс 1000 ₽"))?.review).toBeFalsy();
  });
  it.each([
    ["12:45 500 ₽", 500],
    ["9:07 500,04 руб.", 500.04],
    ["04.07.2026 12:45:09 500 000,05 RUR", 500000.05],
    ["2026-07-04T14:00:52 999.01 RUB", 999.01],
    ["2026-07-04 500 ₽", 500],
    ["04/07/26 500 ₽", 500],
    ["04/07 500 ₽", 500],
    ["04.07 12:45 1 234,56 ₽", 1234.56],
    ["12:45 1,234.56 RUB", 1234.56],
    ["12:45 1.234,56 ₽", 1234.56],
    ["12:45 500 ₽. Доступно 12 345 ₽", 500]
  ] as const)("не принимает дату и время за часть суммы: %s", (text, amount) => {
    expect(parseBankNotification(note("Банк", "Покупка " + text))).toMatchObject({
      amount, type: "EXPENSE", date: "2026-10-03"
    });
  });
  it("оставляет входящий перевод от человека на мой счёт", () => {
    expect(parseBankNotification(note("Банк", "Перевод 500 RUB. от Ивана на мой счёт")))
      .toMatchObject({ amount: 500, type: "INCOME" });
  });
  it.each(["RUB.", "rur.", "руб.", "р.", "₽."])("перевод в %s с указанием отправителя", currency => {
    expect(parseBankNotification(note("Банк", "Перевод 500 " + currency + " от Ивана"))).toMatchObject({
      amount: 500, type: "INCOME"
    });
  });
  it.each([
    "Перевод 500 ₽ с моей карты на мой счёт",
    "Перевод 500 ₽ с вашего счета на вашу карту",
    "Перевод со своего счёта на свою карту 500 ₽",
    "Перевод на мой счет 500 ₽",
    "Оплата 500 ₽ отклонена. Не удалось отправить вам чек",
    "Оплата 500 ₽. Не удалось отправить вам перевод",
    "Оплата 50 USD. Баланс 10000 RUB",
    "Оплата 12:45 ₽",
    "Покупка 12:45 99,50 EUR",
    "Покупка 12:45 100 CNY"
  ])("не предлагает ошибочную рублёвую операцию: %s", text => {
    expect(parseBankNotification(note("Банк", text))).toBeNull();
  });
  it.each([
    "Перевод 500 ₽ с моей карты на карту Ивана",
    "Оплата 500 ₽. Не удалось отправить вам чек",
    "Оплата 500 ₽. Не удалось отправить Вам электронный чек",
    "Оплата 500 ₽. Не удалось отправить вам чек на почту"
  ])("сохраняет подтверждённый расход: %s", text => {
    expect(parseBankNotification(note("Банк", text))).toMatchObject({ amount: 500, type: "EXPENSE" });
  });
  it.each(["1,234.56 RUB", "1.234,56 ₽", "1 234,56 ₽"])("читает сумму целиком: %s", amount => {
    expect(parseBankNotification(note("Банк", "Покупка " + amount))?.amount).toBe(1234.56);
  });
  it.each(["1,000,234.56 RUB", "1.000.234,56 ₽"])("проверяет все группы: %s", amount => {
    expect(parseBankNotification(note("Банк", "Покупка " + amount))?.amount).toBe(1000234.56);
  });
  it.each(["Перевод между вашими счетами 500 ₽", "Перевод 500 ₽ не прошёл",
    "Оплата 500 ₽ не прошла", "Перевод 500 ₽ не прошел", "Покупка 12,34.56 ₽",
    "Покупка 1.234.56 ₽", "Перевод 500 ₽. Не удалось выполнить перевод"
  ])("не предлагает ошибочную операцию %s", text => {
    expect(parseBankNotification(note("Банк", text))).toBeNull();
  });
  it.each(["Перевод 500 руб. от Ивана", "Перевод 500 р. от Ивана"])("доход %s", text => {
    expect(parseBankNotification(note("Банк", text))).toMatchObject({ type: "INCOME", amount: 500 });
  });
  it.each([". Не удалось отправить чек", ". Не удалось начислить бонусы"])(
    "сбой дополнительной услуги не отменяет оплату %s", suffix => {
      expect(parseBankNotification(note("Банк", "Оплата 500 ₽" + suffix))).toMatchObject({
        type: "EXPENSE", amount: 500
      });
    });
  it.each(["500.50", "500,50"])("входящий перевод %s", (amount) => {
    expect(parseBankNotification(note("Банк", "Перевод " + amount + " ₽ от Ивана"))).toMatchObject({ type: "INCOME", amount: 500.5 });
  });
  it.each(["Оплата 500 ₽ отменена", "Покупка 1200 ₽ не выполнена", "Перевод между своими счетами 5000 ₽", "Перевод себе 150 ₽", "Перевод между своими счётами 500 ₽", "Перевод не удался 500 ₽", "Перевод 500 ₽ не удалось выполнить", "Перевод 450 ₽ не выполнен", "Неуспешный перевод 500 ₽"])("не предлагает %s", (text) => {
    expect(parseBankNotification(note("Банк", text))).toBeNull();
  });
  it("SMS Сбера: карта, время, покупка, место, баланс", () => {
    const parsed = parseBankNotification(
      note("900", "ECMC1234 12:34 Покупка 1 250р KOFEMANIYA Баланс: 9 876.54р")
    );
    expect(parsed).toMatchObject({
      type: "EXPENSE",
      amount: 1250,
      merchant: "KOFEMANIYA",
      card: "1234",
      date: "2026-10-03"
    });
  });

  it("SMS Сбера о входящем переводе: «Перевод 500р от …» — доход, а не трата", () => {
    const parsed = parseBankNotification(
      note("900", "СЧЁТ1234 10:00 Перевод 500р от Ивана И. Баланс: 12 300р")
    );
    expect(parsed).toMatchObject({
      type: "INCOME",
      amount: 500,
      merchant: "Ивана И",
      card: "1234"
    });
    // Исходящий перевод тем же словом остаётся тратой.
    expect(
      parseBankNotification(note("900", "СЧЁТ1234 10:05 Перевод 700р Баланс: 11 600р"))
    ).toMatchObject({ type: "EXPENSE", amount: 700 });
  });

  it("карта через дефис (MIR-1234) и «зачислена на карту» не становятся местом", () => {
    expect(
      parseBankNotification(note("900", "MIR-4321 14:05 Покупка 450р PYATEROCHKA Баланс: 9550р"))
    ).toMatchObject({ card: "4321", merchant: "PYATEROCHKA" });
    expect(
      parseBankNotification(note("Банк", "Зарплата 75 000 ₽ зачислена на карту *1234"))
    ).toMatchObject({ type: "INCOME", amount: 75000, merchant: "Зарплата" });
  });

  it("пуш Т-Банка: сумма в заголовке, место в тексте, «Доступно» не сумма", () => {
    const parsed = parseBankNotification(
      note("Покупка 450 ₽", "Пятёрочка. Карта *5678. Доступно 12 345,67 ₽")
    );
    expect(parsed).toMatchObject({
      type: "EXPENSE",
      amount: 450,
      merchant: "Пятёрочка",
      card: "5678"
    });
  });

  it("копейки и RUR (Альфа)", () => {
    const parsed = parseBankNotification(
      note("Альфа-Банк", "Покупка 199,90 RUR. Карта **4321. YANDEX*GO. Баланс 5 000,00 RUR")
    );
    expect(parsed).toMatchObject({ type: "EXPENSE", amount: 199.9, card: "4321" });
    expect(parsed?.merchant).toMatch(/YANDEX/);
  });

  it("оплата с запятой после суммы", () => {
    const parsed = parseBankNotification(note("ВТБ", "Оплата 320р, Вкусно и точка. Остаток 1000р"));
    expect(parsed).toMatchObject({ type: "EXPENSE", amount: 320, merchant: "Вкусно и точка" });
  });

  it("зачисление и перевод от — доход; возврат покупки — тоже доход", () => {
    expect(parseBankNotification(note("Сбер", "Зачисление 50 000р Баланс: 60 000р"))).toMatchObject(
      {
        type: "INCOME",
        amount: 50000
      }
    );
    expect(parseBankNotification(note("Т-Банк", "Перевод от Ивана И. 1 500 ₽"))).toMatchObject({
      type: "INCOME",
      amount: 1500
    });
    expect(parseBankNotification(note("Банк", "Возврат покупки 700 ₽ OZON"))).toMatchObject({
      type: "INCOME",
      amount: 700
    });
  });

  it("отказ, коды, «недостаточно средств» и просто сообщения — мимо", () => {
    expect(
      parseBankNotification(note("900", "Отказ: покупка 5000р, недостаточно средств"))
    ).toBeNull();
    expect(
      parseBankNotification(note("900", "Код 1234 для оплаты 500р в OZON. Никому не сообщайте"))
    ).toBeNull();
    expect(parseBankNotification(note("Мама", "Купи хлеба, 100 рублей оставила"))).toBeNull();
    expect(parseBankNotification(note("Банк", "Покупка в магазине"))).toBeNull();
  });

  it("одно и то же уведомление — один ключ, другое — другой", () => {
    const a = parseBankNotification(note("Покупка 450 ₽", "Пятёрочка"));
    const b = parseBankNotification(note("Покупка 450 ₽", "Пятёрочка"));
    const c = parseBankNotification({ ...note("Покупка 450 ₽", "Пятёрочка"), at: at + 60_000 });
    expect(a?.id).toBe(b?.id);
    expect(a?.id).not.toBe(c?.id);
  });
});

describe("предложения из уведомлений", () => {
  const base = parseBankNotification(note("Покупка 450 ₽", "Пятёрочка. Карта *5678"))!;

  it("сливаются по ключу, новые сверху, старше двух недель — забыты", () => {
    const old = { ...base, id: "old", at: at - 20 * 86_400_000 };
    const newer = { ...base, id: "new", at: at + 1000 };
    const merged = mergeSuggestions([base, old], [base, newer], at + 2000);
    expect(merged.map((item) => item.id)).toEqual(["new", base.id]);
  });

  it("отклонённое или записанное не возвращается, когда банк присылает его снова", () => {
    const handled = addHandled([], base.id);
    expect(mergeSuggestions([], [base], at + 1000, handled)).toEqual([]);
    expect(addHandled(handled, base.id)).toEqual([base.id]);
  });

  it("не скрывает совпадение суммы в соседний день, другой валюте или на другом счёте", () => {
    expect(alreadyRecorded(base, [{ ...base, currency: "USD" }])).toBe(false);
    expect(pendingSuggestions([base], [{ ...base, accountId: "other" }], new Set(), () => "card")).toEqual([base]);
    expect(alreadyRecorded(base, [{ amount: 450, date: "2026-10-04", type: "EXPENSE" }])).toBe(
      false
    );
    expect(alreadyRecorded(base, [{ amount: 450, date: "2026-10-06", type: "EXPENSE" }])).toBe(
      false
    );
    expect(alreadyRecorded(base, [{ amount: 450, date: "2026-10-03", type: "INCOME" }])).toBe(
      false
    );
  });

  it("одна операция в учёте закрывает одно уведомление: второй кофе не прячется", () => {
    const second = { ...base, id: "second", at: base.at + 60_000 };
    const ledger = [{ id: "tx1", amount: 450, date: base.date, type: "EXPENSE" }];
    // Записано руками одно — ждёт второе.
    expect(pendingSuggestions([second, base], ledger).map((item) => item.id)).toEqual(["second"]);
    // Записано из самого уведомления — соседнее того же размера не трогает.
    expect(pendingSuggestions([second], ledger, new Set(["tx1"])).map((item) => item.id)).toEqual([
      "second"
    ]);
    // Две операции — обе закрыты.
    expect(pendingSuggestions([second, base], [...ledger, { ...ledger[0], id: "tx2" }])).toEqual(
      []
    );
  });

  it("счёт — по цифрам карты, категория — по прошлым операциям; не нашли — null", () => {
    const refs = {
      accounts: [
        { id: "a1", name: "Наличные" },
        { id: "a2", name: "Т-Банк 5678" }
      ],
      categories: [
        { id: "food", kind: "EXPENSE" },
        { id: "salary", kind: "INCOME" }
      ],
      rules: [],
      history: [
        { description: "Пятёрочка", type: "EXPENSE" as const, category: { id: "food" } },
        { description: "Пятёрочка у дома", type: "EXPENSE" as const, category: { id: "food" } }
      ],
      lastAccount: "a1"
    };
    expect(resolveTarget(base, refs)).toEqual({ accountId: "a2", categoryId: "food" });
    const unknown = { ...base, merchant: "Совсем новое место", card: null };
    expect(resolveTarget(unknown, refs)).toEqual({ accountId: "a1", categoryId: null });
  });

  it("рублёвое уведомление не записывается на валютный счёт", () => {
    const refs = {
      accounts: [
        { id: "usd", name: "Долларовая", currency: "USD" },
        { id: "rub", name: "Карта", currency: "RUB" }
      ],
      categories: [{ id: "food", kind: "EXPENSE" }],
      rules: [],
      history: [],
      lastAccount: "usd"
    };
    expect(resolveTarget({ ...base, card: null }, refs).accountId).toBe("rub");
  });
});
