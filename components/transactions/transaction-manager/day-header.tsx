"use client";

import { cn } from "@/lib/utils";
import { formatCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import type { groupByDay } from "@/lib/transactions/day-groups";

/**
 * «Сегодня 13 окт. 2026 · −2 340 ₽» над карточками одного дня.
 *
 * Дата дня — главный ориентир при листании, а была она мелкой серой подписью
 * и терялась между карточками. Теперь — цветом текста, полужирная и крупнее
 * подписей в карточках. И прилипает под шапкой приложения, пока листаешь этот
 * день (`sticky-under-topbar`): заголовок стоит первым в обёртке своего дня,
 * так что следующий день вытесняет его, а не ложится сверху.
 */
export function DayHeader({ group, desktop = false }: { desktop?: boolean; group: ReturnType<typeof groupByDay>[number] }) {
  const { t } = useI18n();
  const label =
    group.when === "today"
      ? t("tx.day.today")
      : group.when === "yesterday"
        ? t("tx.day.yesterday")
        : formatDate(group.day);
  return (
    <div className={desktop ? "bg-card" : "sticky-under-topbar z-10 bg-card"}>
    <div
      data-testid={desktop ? "day-total" : "day-header"}
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-secondary px-2 py-1.5 text-sm font-semibold text-foreground min-[380px]:px-3",
        desktop ? "py-1" : "min-[380px]:py-2"
      )}
    >
      <span className="min-w-0 truncate">
        {label}
        {group.when !== "other" ? (
          <span className="ml-1.5 hidden min-[380px]:inline text-sm font-normal text-muted-foreground">
            {formatDate(group.day)}
          </span>
        ) : null}
      </span>
      <span className="num ml-auto flex flex-wrap items-center justify-end gap-x-2">
        {group.income > 0 && group.expense > 0 && (
          <span className="text-xs font-normal text-muted-foreground">
            +{formatCurrency(group.income, group.currency)} · −{formatCurrency(group.expense, group.currency)}
          </span>
        )}
        <span className="text-xs font-normal text-muted-foreground">{t("fx.day")}</span>
        <span className={group.income > group.expense ? "text-success" : "text-foreground"}>
          {group.income > group.expense ? "+" : ""}{formatCurrency(group.income - group.expense, group.currency)}
        </span>
      </span>
    </div>
    </div>
  );
}
