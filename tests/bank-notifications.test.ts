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

describe("банковские уведомления · 2.19.15", () => {
  it.each([
    "500 ₽ на карту Ивана по договору от 24.12.2026",
    "500 ₽ на карту Ивана по договору от 24 декабря",
    "500 ₽ получателю по счёту от 2026-12-24",
    "500 ₽ по поручению от ООО Пример",
    "500 ₽ на карту Ивана по заявке от клиента"
  ])("не считает «от» отправителем в назначении: %s", text => {
    expect(parseBankNotification(note("Перевод", text)))
      .toMatchObject({ amount: 500, type: "EXPENSE", review: true });
  });

  it.each(["от Ивана", "от ООО Пример", "от Анны по договору от 24.12.2026", "от Петра на мой счёт"])(
    "определяет отправителя: %s", sender => {
      expect(parseBankNotification(note("Перевод СБП", "500 RUB. " + sender)))
        .toMatchObject({ amount: 500, type: "INCOME" });
    });

  const times = [
    "12:45:10 UTC+3", "12:45 UTC +03:00", "12:45:10 GMT-5", "12:45:10 (UTC+3)",
    "12:45:10 МСК+3", "2026-12-24T12:45:10.123+03:00", "2026-12-24T12:45:10-0500",
    "24/12/2026 12:45:10,900 UTC−04:00", "12:45:10 GMT+0530"
  ];
  it.each(times)("убирает всё время с поясом: %s", time => {
    for (const [amount, expected] of [["500 ₽", 500], ["1 250,50 RUB", 1250.5], ["900,09р", 900.09]]) {
      expect(parseBankNotification(note("Покупка", time + " " + amount))).toMatchObject({ amount: expected });
    }
    expect(parseBankNotification(note("Покупка", time + " ₽"))).toBeNull();
  });

  it.each(["VISA *1234", "VISA Classic •• 1234", "MasterCard Gold **1234", "МИР …1234",
    "…1234", "...1234", "••••1234", "VISA-1234", "MIR хх1234", "Мир (***1234)", "💳 *1234"])(
    "между своими картами: %s", card => {
      expect(parseBankNotification(note("Перевод", "500 ₽ с вашей карты " + card + " на вашу карту MIR *5678")))
        .toBeNull();
      expect(parseBankNotification(note("Перевод", "500 ₽ с вашей карты " + card + " на карту Ивана *5678")))
        .toMatchObject({ amount: 500, type: "EXPENSE" });
    });

  it.each(["Перевод между счетами 500 ₽", "Перевод 500 ₽ с *1234 на *5678",
    "Перевод СБП 500 ₽ на карту *5678", "Перевод 500 ₽ от +7 900 000 00 00",
    "Покупка 500 ₽ комиссия 30 ₽", "Покупка 1.234 ₽", "Покупка 500 ₽, возврат 100 ₽",
    "Покупка 25 USD. Списано 2000 ₽", "Покупка 500 ₽, кешбэк 10%"])(
    "не записывает неоднозначную подсказку одним нажатием: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toMatchObject({ review: true });
    });
  it.each(["Код для оплаты 500 ₽: 1234", "OTP 2345 for payment 500 RUB", "PIN 1234. Покупка 500 ₽",
    "Подтвердите перевод 500 ₽", "Никому не сообщайте 123456 для оплаты 500 ₽", "Покупка 500 ₽ в обработке",
    "Запрос на перевод 500 ₽", "Покупка 500 ₽ заблокирована", "Ожидается списание 500 ₽",
    "Pending payment 500 RUB", "Покупка 500 ₽ не подтверждена", "Не списано 500 ₽", "Отменён возврат 500 ₽",
    "Оплата 50 USD. Доступный остаток: 4000 ₽", "Оплата 50 EUR. Баланс карты *4321: 4000 ₽",
    "Оплата 20 EUR. Доступно: +400 ₽", "Покупка 30 CNY. Комиссия 12 ₽", "Покупка 50 USD. Курс 90 ₽",
    "Покупка 1 23 ₽", "Списание 0 ₽", "Возврат покупки будет зачислен 500 ₽",
    "Внесите оплату 500 ₽", "Оплата 500 ₽ не выполнена", "Перевод между моими картами 500 ₽"])(
    "отбрасывает секретные, неподтверждённые или ошибочные сообщения: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toBeNull();
    });
  it.each(["Возврат покупки 149,90 ₽", "Refund 149.90 RUB", "Возвращено за покупку 149,90 ₽"])(
    "подтверждённый возврат: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toMatchObject({ type: "INCOME", amount: 149.9 });
    });
  it("не сохраняет полный номер карты в исходнике или названии", () => {
    const parsed = parseBankNotification(note("Банк", "Покупка 500 ₽ по карте 4111 1111 1111 1234"));
    expect(parsed).toMatchObject({ amount: 500, card: "1234" });
    expect(JSON.stringify(parsed)).not.toContain("4111");
  });
  it.each(["Оплата 99 USD. Списано 100 USD. Баланс 1000 ₽", "Оплата 12 EUR. Остаток по карте 1234: 500 ₽",
    "Списано 10 USD, комиссия 100 ₽", "Покупка 1234 56 ₽", "Оплата 4.500.00 руб.",
    "Покупка 500 рубинов", "Кэшбэк 5% за покупки от 500 ₽", "Оплатите до 31.12.2026 сумму 500 ₽",
    "Покупка от 500 ₽ в супермаркете", "Покупка 500 ₽. Для подтверждения нажмите кнопку",
    "Заявка на перевод 500 ₽", "Покупка 500 ₽ не проведена", "Payment 500 RUB not approved",
    "Попытка списания 500 ₽", "Успейте оплатить 500 ₽", "Покупка 10000000000000099 ₽",
    "Покупка 500 ₽ не была выполнена", "Зачисление 500 ₽ не произошло"])(
    "не использует баланс, акцию, испорченную сумму или отмену как сумму операции: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toBeNull();
    });
  it("не включает служебные цифры в сумму при сочетании даты, карты и часового пояса", () => {
    for (const card of ["MIR-1234", "VISA *1234", "Карта …1234", "СЧЕТ1234", "MC ••1234"]) {
      for (const time of times) {
        for (const [price, amount] of [["123,45", 123.45], ["500", 500], ["1 999", 1999], ["1.234,56", 1234.56]]) {
          expect(parseBankNotification(note("900", card + " " + time + " Покупка " + price + " ₽. Баланс 1000 ₽")))
            .toMatchObject({ amount, card: "1234", type: "EXPENSE" });
        }
      }
    }
  });
  it.each(["Карта *1234", "VISA1234", "MIR …1234", "Mastercard **1234"])(
    "не считает последние цифры карты суммой: %s", card => {
      expect(parseBankNotification(note("Покупка", card + " 500 ₽"))).toMatchObject({ amount: 500, card: "1234" });
    });
  it.each(["Списание с карты 5000 ₽", "Зачисление на карту 1000,90 RUB", "Пополнение счёта 1250 ₽"])(
    "не выбирает счёт по четырём цифрам суммы: %s", text => {
      expect(parseBankNotification(note("Банк", text))?.card).toBeNull();
    });
  it.each(["К оплате 500 ₽ до 05.01", "Подтвердить оплату 500 ₽", "Покупка 500 ₽. Не хватило средств",
    "Заявка на возврат 500 ₽", "Пополнение не поступило 500 ₽", "Списание 500 ₽ будет произведено завтра",
    "Покупка 5 бонусов, остаток средств 100 ₽", "Покупка бонусами. Доступно для покупок 123 ₽",
    "Покупка 12 BYN, комиссия 10 ₽", "Оплата EUR 15, курс 95 ₽", "Покупка 1’25 ₽",
    "Возврат до 500 ₽ за покупку", "Возможен возврат товара 500 ₽", "Списание 500 ₽ приостановлено",
    "Возврат 500 ₽ в течение 3 дней", "Покупка 500 ₽. Платёж не прошёл", "Зачисление 500 ₽ ожидается"])(
    "не подменяет операцию обещанием, рекламой, комиссией или остатком: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toBeNull();
    });
  it.each(["Покупка 500 ₽, возврат до 10%", "Списание средств: 500 ₽. Возможен возврат товара",
    "Покупка 500 ₽. Условия возврата на сайте", "Покупка 500 ₽. Возврат 10% бонусами",
    "Оплата 500 ₽. Возврат до 50 ₽"])("не превращает покупку в доход: %s", text => {
    expect(parseBankNotification(note("Банк", text))).toMatchObject({ type: "EXPENSE", amount: 500, review: true });
  });
  it.each(["Входящий перевод 450 ₽", "Вам поступил перевод 450 ₽", "Получен перевод 450 ₽",
    "Перевод получен 450 ₽", "Получен перевод СБП 450 ₽", "Перевод 450 ₽ зачислен на карту"])(
    "входящий перевод: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toMatchObject({ type: "INCOME", amount: 450 });
    });
  it.each([["12'500 ₽", 12500], ["1’250 RUB", 1250], ["1’234’567.89 RUR", 1234567.89]] as const)(
    "группа тысяч с апострофом: %s", (text, amount) => {
      expect(parseBankNotification(note("Покупка", text))).toMatchObject({ amount });
    });
  it("исключает курс и комиссию для всех валют ISO, когда нет подтверждённого рублёвого списания", () => {
    for (const iso of Intl.supportedValuesOf("currency")) {
      if (iso === "RUB" || iso === "RUR") continue;
      expect(parseBankNotification(note("Покупка", "100 " + iso + ", комиссия 5 ₽"))).toBeNull();
      expect(parseBankNotification(note("Оплата", iso + " 15, курс 95 ₽"))).toBeNull();
    }
  });
  it.each(["Вам поступило 500 ₽", "Поступило 500 руб. по СБП", "Поступили 500 RUB", "На счёт поступило 500 ₽"])(
    "поступление без слова «перевод»: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toMatchObject({ type: "INCOME", amount: 500 });
    });
  it.each(["Вам доступна покупка в рассрочку до 500 ₽", "На покупку 500 ₽ действует скидка 20%",
    "Скидка 20% на покупку 500 ₽", "Покупка в рассрочку до 500 ₽", "Потратьте 500 ₽ на покупки",
    "Кэшбэк до 500 ₽ при оплате картой", "Вам поступило предложение об оплате 500 ₽"])(
    "не предлагает рекламные сообщения: %s", text => {
      expect(parseBankNotification(note("Банк", text))).toBeNull();
    });
  it.each(["Если вы не совершали операцию, заблокируйте карту", "Если не совершали покупку — позвоните в банк",
    "Если эту операцию совершили не вы, обратитесь в банк"])(
    "обычное предупреждение после оплаты: %s", disclaimer => {
      expect(parseBankNotification(note("Банк", "Оплата 500 ₽. " + disclaimer))).toMatchObject({
        type: "EXPENSE", amount: 500, merchant: ""
      });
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

describe("сумма операции отдельно от комиссии, часового пояса и будущего платежа", () => {
  it.each(["23:59:01+03", "10:00:00+3", "08:30:01.256−05", "10:00:00-11"])("короткое смещение %s", time => {
    const result = parseBankNotification(note("Банк", "Покупка " + time + " 125 ₽"));
    // -11 может относиться и к смещению, и к сумме. Показываем оба варианта.
    expect(result).toMatchObject(time.endsWith("-11")
      ? { amount: 11125, alternateAmount: 125, review: true }
      : { amount: 125, review: true });
  });
  it.each(["Срок оплаты 500 ₽ до завтра", "Оплата 5 000 ₽ не требуется", "Списание 100 ₽ через 2 дня",
    "Списание автоплатежа 300 ₽ завтра"])("не выполнено: %s", text => {
    expect(parseBankNotification(note("Банк", text))).toBeNull();
  });
  it("выбирает сумму операции при комиссии в начале и просит проверить", () => {
    expect(parseBankNotification(note("Банк", "Комиссия 20 ₽. Перевод 500 ₽")))
      .toMatchObject({ amount: 500, review: true });
    expect(parseBankNotification(note("Расход", "500 ₽"))).toMatchObject({ amount: 500, type: "EXPENSE" });
  });
});

it.each([
  ["Покупка 31.12.2026 10:45:00-1200,45 ₽", 1200.45, "EXPENSE"],
  ["Зачисление 12:34:25+1500 ₽", 1500, "INCOME"],
  ["Покупка 10:10-1 250 ₽", 1250, "EXPENSE"],
  ["Покупка картой 1234 500 ₽", 500, "EXPENSE"],
  ["Перевод по номеру телефона от Ивана 500 ₽", 500, "INCOME"]
] as const)("не путает время, номер и подписанную сумму: %s", (text, amount, type) => {
  expect(parseBankNotification(note("Банк", text))).toMatchObject({ amount, type });
});
