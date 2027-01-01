"use client";

// «Можно тратить сегодня» — одно число на каждый день.
//
// Одна строка под сводкой: сколько осталось на сегодня (цвет — укладываемся
// или нет) и сколько в день до конца месяца. Нажатие раскрывает расчёт и
// вчерашние траты: число, которому нельзя проверить происхождение, быстро
// перестают слушать.

import { ChevronDown, Wallet } from "lucide-react";
import { useState } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { useApiPageData } from "@/hooks/use-api-page-data";
import type { Allowance } from "@/lib/analytics/daily-allowance";
import { AnimatedMoney } from "@/components/ui/animated-value";
import { Expand } from "@/components/ui/expand";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

const EMPTY: Allowance = {
  perDay: 0,
  leftToday: 0,
  daysLeft: 1,
  budget: 0,
  incomeSource: "actual",
  carryOver: 0,
  status: "ok",
  spentToday: 0,
  spentYesterday: 0,
  spentBeforeToday: 0,
  upcoming: 0,
  income: 0
};

const TONE: Record<Allowance["status"], string> = {
  ok: "text-success",
  tight: "text-warning",
  over: "text-destructive"
};

export function DailyAllowanceCard({ currency }: { currency: string }) {
  const { t, locale } = useI18n();
  const { data } = useApiPageData(EMPTY, "/allowance");
  const [open, setOpen] = useState(false);

  // Ни доходов, ни трат — считать нечего; пустая карточка с нулём только пугает.
  if (!(data.income > 0) && !data.carryOver && !(data.spentToday > 0) && data.budget === 0)
    return null;

  const money = (value: number) => formatCurrency(value, currency);
  const minus = (value: number) => (value > 0 ? `−${money(value)}` : money(0));
  const over = data.status === "over";
  // «Перебор» бывает двух видов, и объяснять их надо по-разному: кончился
  // весь месяц (доходы и остаток уже потрачены) или только сегодняшняя доля —
  // тогда месяц в порядке, просто завтра на день выйдет меньше.
  const overMonth = over && data.budget <= 0;

  // Узкая полоса, а не большая карточка: одно число на каждый день не должно
  // заслонять остальную главную. Всё прочее — по нажатию.
  return (
    <Card data-testid="daily-allowance" className="daily-summary">
      <button
        type="button"
        className="daily-summary-button flex min-h-[4.5rem] w-full items-center gap-2 rounded-2xl px-3 py-2.5 sm:gap-3 sm:px-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        {/* Значок — только там, где есть место: на телефоне он выталкивал
            заголовок на вторую строку. */}
        <span className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary sm:flex">
          <Wallet className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium [overflow-wrap:anywhere]">
            {t("allow.title")}
          </span>
          <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {over
              ? t(overMonth ? "allow.over" : "allow.overToday")
              : data.spentToday > 0
                ? t("allow.spentOf", {
                    spent: money(data.spentToday),
                    perDay: money(data.perDay)
                  })
                : t("allow.perDayShort")}
          </span>
          {!open && data.upcoming > 0 && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{locale === "en" ? "Upcoming payments" : "Предстоящие платежи"} · <span className="font-medium tabular-nums text-foreground">{money(data.upcoming)}</span></span>}
        </span>
        <span className={cn("min-w-0 max-w-[48%] text-right text-lg font-semibold tabular-nums [overflow-wrap:anywhere]", TONE[data.status])}>
          <AnimatedMoney value={Math.max(data.leftToday, 0)} currency={currency} />
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180"
          )}
        />
      </button>
      <Expand open={open}>
        <CardContent className="space-y-3 border-t pt-3">
          {over ? (
            <p className="text-xs text-muted-foreground">
              {t(overMonth ? "allow.overHint" : "allow.overTodayHint")}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 text-xs">
            {data.spentToday > 0 ? (
              <span className="rounded-full bg-muted px-2.5 py-1 tabular-nums">
                {t("allow.todaySpent", { amount: money(data.spentToday) })}
              </span>
            ) : null}
            <span className="rounded-full bg-muted px-2.5 py-1 tabular-nums">
              {t("allow.yesterday", { amount: money(data.spentYesterday) })}
            </span>
          </div>
          <p className="text-xs font-medium text-muted-foreground">{t("allow.how")}</p>
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,45%)] gap-x-2 gap-y-1 text-sm tabular-nums [overflow-wrap:anywhere]">
            <dt className="text-muted-foreground">
              {data.incomeSource === "average" ? t("allow.incomeAverage") : t("allow.income")}
            </dt>
            <dd className="text-right">{money(data.income)}</dd>
            {/* Остаток с прошлого — своей строкой: без неё «осталось на месяц»
                не сходилось бы на глаз с доходами и тратами выше. */}
            <dt className="text-muted-foreground">
              {data.carryOver < 0 ? t("allow.carryDeficit") : t("allow.carry")}
            </dt>
            <dd className="text-right" data-testid="allowance-carry">
              {data.carryOver > 0
                ? `+${money(data.carryOver)}`
                : data.carryOver < 0
                  ? `−${money(-data.carryOver)}`
                  : money(0)}
            </dd>
            <dt className="text-muted-foreground">{t("allow.spent")}</dt>
            <dd className="text-right">{minus(data.spentBeforeToday)}</dd>
            <dt className="text-muted-foreground">{t("allow.upcoming")}</dt>
            <dd className="text-right">{minus(data.upcoming)}</dd>
            <dt className="text-muted-foreground">{t("allow.left")}</dt>
            <dd className="text-right font-medium">{money(data.budget)}</dd>
            <dt className="text-muted-foreground">{t("allow.days")}</dt>
            <dd className="text-right">{data.daysLeft}</dd>
            <dt className="text-muted-foreground">{t("allow.share")}</dt>
            <dd className="text-right">{money(data.perDay)}</dd>
            <dt className="text-muted-foreground">{t("allow.deduct")}</dt>
            <dd className="text-right">{minus(data.spentToday)}</dd>
            <dt className="border-t pt-2 font-medium">{t(data.leftToday < 0 ? "allow.excess" : "allow.remaining")}</dt>
            <dd className="border-t pt-2 text-right font-semibold">{money(Math.abs(data.leftToday))}</dd>
          </dl>
          <p className="text-xs text-muted-foreground">{t("allow.distinction")}</p>
          {data.incomeSource === "average" ? (
            <p className="text-xs text-muted-foreground">{t("allow.byAverage")}</p>
          ) : null}
          {data.carryOver < 0 ? (
            <p className="text-xs text-muted-foreground">{t("allow.carryDeficitHint")}</p>
          ) : null}
        </CardContent>
      </Expand>
    </Card>
  );
}
