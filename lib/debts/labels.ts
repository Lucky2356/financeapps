import type { Locale } from "@/lib/i18n/catalog";

export function debtLabels(locale: Locale) {
  return locale === "en"
    ? {
        schedule: "For automatic payments, enter a monthly amount above zero and a payment day from 1 to 31.",
        noAccount: "No payment account",
        noDate: "No payment date",
        payoff: "Estimated payoff",
        shortage: "Shortfall"
      }
    : {
        schedule: "Для автоплатежа укажите сумму больше нуля и день платежа от 1 до 31.",
        noAccount: "Счёт не указан",
        noDate: "Дата платежа не указана",
        payoff: "Ориентировочное погашение",
        shortage: "Не хватит"
      };
}
