package ru.lucky2356.financeapps;

/** Standalone JVM test of the actual Android listener filter, using synthetic data only. */
public final class BankFilterTest {
    public static void main(String[] args) {
        java.util.Set<String> groupKeys = new java.util.HashSet<>();
        BankFilter.Occurrences group = new BankFilter.Occurrences();
        BankFilter.Occurrences repeated = new BankFilter.Occurrences();
        for (int i = 0; i < 250; i++) {
            String line = "Покупка 350 ₽";
            String id = group.key("group", 1, line);
            if (!groupKeys.add(id) || !id.equals(repeated.key("group", 1, line)))
                throw new AssertionError("Long group " + i);
        }
        java.util.Set<String> allowed = java.util.Collections.singleton("test.bank");
        String body = "Покупка 10:00:00-1 000 ₽";
        if (!BankFilter.trusted(allowed, "test.bank") || !BankFilter.accept("Bank", body) ||
            BankFilter.trusted(allowed, "test.bank.other") || BankFilter.trusted(null, "test.bank")) {
            throw new AssertionError("Trusted source");
        }
        BankFilter.Occurrences first = new BankFilter.Occurrences();
        BankFilter.Occurrences replay = new BankFilter.Occurrences();
        String key = first.key("id", 1, body);
        String second = first.key("id", 1, body);
        replay.key("id", 1, "Покупка 5 ₽");
        if (key.equals(second) || !key.equals(replay.key("id", 1, body)) ||
            !second.equals(replay.key("id", 1, body)) || !key.equals(first.key("id", 2, body))) {
            throw new AssertionError("Repeated summary line");
        }
        for (String word : new String[] {"Платёж", "Внесение наличных", "Покупка", "Оплата", "Спис.", "Снятие", "Выдача наличных",
                "Перевод", "Вам перевели", "Зачисление", "Пополнение", "Поступление", "Возврат",
                "Поступило", "Получен перевод", "Входящий перевод",
                "ВОЗВРАЩЁН", "Кешбэк", "Кэшбэк", "Debit", "Purchase", "Payment", "Refund", "Cashback"}) {
            for (String amount : new String[] {"500 руб.", "1\u202f234,56\u00a0₽", "500р", "500 RUR",
                    "500 RUB. от Ивана", "1.234,56 рублей", "500 рублей", "500 РУБ"}) {
                if (!BankFilter.accept(word, amount)) throw new AssertionError(word + " " + amount);
            }
        }
        for (String secret : new String[] {"ПИН 9876", "Введите 1234 для завершения", "Никому не говорите 1234", "Код", "пароль", "пароля", "PASSWORD", "Code", "OTP123",
                "PIN", "CVV2", "CVC", "Операцию подтвердите", "Никому не сообщайте", "ко\u200bд"}) {
            if (BankFilter.accept("Оплата", "500 ₽ " + secret)) throw new AssertionError(secret);
        }
        for (String other : new String[] {"500 USD", "500 рублейский", "500 результатов", "500 RUBBISH",
                "500 $"}) {
            if (BankFilter.accept("Оплата", other)) throw new AssertionError(other);
        }
        if (BankFilter.accept("Баланс", "500 ₽") ||
            BankFilter.accept("Оплата", "500 ₽" + new String(new char[1000]))) throw new AssertionError();
    }
}
