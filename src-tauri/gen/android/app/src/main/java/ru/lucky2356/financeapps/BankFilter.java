package ru.lucky2356.financeapps;

import java.util.regex.Pattern;

/** Filter before writing the encrypted Android inbox. JS decides amount and direction. */
final class BankFilter {
    private static Pattern pattern(String value) {
        return Pattern.compile(value, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    }

    // Only the last digit is needed here. Do not try to parse grouping twice.
    private static final Pattern RUB = pattern(
        "[0-9] *(?:₽|руб(?:лей|ля|ль)?(?![а-яё])|р\\.?(?![а-яё])|ru[br](?![a-z]))");
    private static final Pattern MOVEMENT = pattern(
        "расход|плат[её]ж|внесение налич|покупк|оплат|списан|спис\\.|снятие|выдача налич|перевод|payment|purchase|debit|" +
        "зачислен|пополнен|поступлен|поступил|вам перевели|возврат|возвращ[её]н|к[еэ]шб[еэ]к|cashback|refund");
    private static final Pattern SECRET = pattern(
        "(?<![а-яё])код(?![а-яё])|парол|code|password|подтвердите|для подтверждения|никому не (?:сообщ|говор|назыв|переда)|" +
        "пин(?![а-яё])|пин[- ]?код|введите|не делитесь|для завершения|одноразов|подтверждени[ея] (?:покупки|операции)|" +
        "(?<![a-z])(?:otp|pin|cvv2?|cvc2?)(?![a-z])");
    private static final Pattern SPACE = Pattern.compile("[\\s\\p{Z}]+");
    private static final Pattern INVISIBLE = Pattern.compile("\\p{Cf}");

    static boolean secret(String text) {
        return SECRET.matcher(SPACE.matcher(INVISIBLE.matcher(text).replaceAll("")).replaceAll(" ")).find();
    }

    static boolean trusted(java.util.Set<String> allowed, String pkg) {
        return allowed != null && !pkg.isEmpty() && allowed.contains(pkg);
    }

    /** One per Android post. Replays produce the same keys even after an unrelated line moves. */
    static final class Occurrences {
        private final java.util.Map<String, Integer> counts = new java.util.HashMap<>();

        String key(String nativeKey, long at, String body) {
            String pair = at + ":" + body;
            int index = counts.getOrDefault(pair, 0);
            counts.put(pair, index + 1);
            return index == 0 ? nativeKey : nativeKey + ":" + index;
        }
    }

    static boolean accept(String title, String body) {
        // Never keep only a prefix omitting a trailing refusal or a secret warning.
        if (title.length() > 300 || body.length() > 1000) return false;
        String text = SPACE.matcher(INVISIBLE.matcher(title + " " + body).replaceAll("")).replaceAll(" ");
        return !SECRET.matcher(text).find() && RUB.matcher(text).find() && MOVEMENT.matcher(text).find();
    }
}
