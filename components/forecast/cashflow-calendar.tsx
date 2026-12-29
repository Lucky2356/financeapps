"use client";

import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  isSameMonth,
  startOfMonth,
  subMonths
} from "date-fns";
import { enUS, ru } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ForecastEvent } from "@/types/finance";
import { budgetResetMarker, type CalendarMarker } from "@/lib/calendar/markers";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";
import { InfoHint } from "@/components/info-hint";

type DayBucket = { income: number; expense: number; events: ForecastEvent[] };

const MARKER_DOT: Record<CalendarMarker["kind"], string> = {
  goal: "bg-primary",
  "budget-reset": "bg-amber-500",
  dividend: "bg-emerald-500"
};

export function CashflowCalendar({
  events,
  currency,
  markers = []
}: {
  events: ForecastEvent[];
  currency: string;
  markers?: CalendarMarker[];
}) {
  const { t, locale } = useI18n();
  const dfLocale = locale === "en" ? enUS : ru;
  const weekdays = t("cal.weekdays").split(",");
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState<string | null>(null);

  // Group planned events by calendar day (YYYY-MM-DD).
  const byDay = useMemo(() => {
    const map = new Map<string, DayBucket>();
    for (const event of events) {
      const key = event.date.slice(0, 10);
      const bucket = map.get(key) ?? { income: 0, expense: 0, events: [] };
      if (event.type === "INCOME") bucket.income += event.amount;
      else bucket.expense += event.amount;
      bucket.events.push(event);
      map.set(key, bucket);
    }
    return map;
  }, [events]);

  // Overlay markers (goal deadlines, dividends) + the budget reset for the month.
  const markersByDay = useMemo(() => {
    const all = [...markers, budgetResetMarker(month, t("cal.budgetReset"))];
    const map = new Map<string, CalendarMarker[]>();
    for (const marker of all) {
      const list = map.get(marker.date) ?? [];
      list.push(marker);
      map.set(marker.date, list);
    }
    return map;
  }, [markers, month, t]);

  const days = useMemo(() => {
    const start = startOfMonth(month);
    const end = endOfMonth(month);
    const leadingBlanks = (start.getDay() + 6) % 7; // Monday-first offset
    return [...Array(leadingBlanks).fill(null), ...eachDayOfInterval({ start, end })];
  }, [month]);

  const selectedBucket = selected ? byDay.get(selected) : undefined;
  const selectedMarkers = selected ? markersByDay.get(selected) : undefined;
  const todayKey = format(new Date(), "yyyy-MM-dd");

  return (
    <Card>
      {/* Заголовок с вопросиком и переключатель месяцев в одну строку на
          узком телефоне не помещаются: без переноса последняя кнопка сжималась
          и выезжала за край. Переключатель уходит на вторую строку целиком. */}
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex max-w-full flex-wrap items-center gap-1.5">
          {t("cal.title")}
          <InfoHint text="tip.cal.title" />
        </CardTitle>
        <div className="flex min-w-0 max-w-full items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("bud.prevMonth")}
            onClick={() => setMonth((m) => subMonths(m, 1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="w-32 min-w-0 text-center text-sm font-medium capitalize [overflow-wrap:anywhere]">
            {format(month, "LLLL yyyy", { locale: dfLocale })}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("bud.nextMonth")}
            onClick={() => setMonth((m) => addMonths(m, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
          {weekdays.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {days.map((day, index) => {
            if (!day) return <div key={`blank-${index}`} />;
            const key = format(day, "yyyy-MM-dd");
            const bucket = byDay.get(key);
            const dayMarkers = markersByDay.get(key);
            const isToday = key === todayKey;
            const isSelected = key === selected;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelected(isSelected ? null : key)}
                className={cn(
                  "flex min-h-14 flex-col items-stretch gap-0.5 rounded-md border px-0.5 py-1 text-left sm:px-1 transition-colors hover:bg-muted/50",
                  !isSameMonth(day, month) && "opacity-40",
                  isSelected && "border-primary ring-1 ring-primary",
                  isToday && !isSelected && "border-primary/60"
                )}
              >
                <span
                  className={cn(
                    "text-[11px]",
                    isToday ? "font-bold text-primary" : "text-muted-foreground"
                  )}
                >
                  {format(day, "d")}
                </span>
                {/* На телефоне в клетке остаётся около тридцати пикселей: семь
                    колонок на 328 px ширины. Сумма в них обрезалась до огрызка
                    вроде «+1…», то есть до нечитаемого — а календарь и
                    открывают ради того, чтобы увидеть, где деньги приходят и
                    уходят. Ниже sm вместо цифры полоска нужного цвета: день с
                    приходом виден сразу, а сумма читается по нажатию на день,
                    и для чтения с экрана она никуда не девается. */}
                {bucket?.income ? (
                  <>
                    <span className="hidden truncate rounded bg-success/15 px-1 text-[10px] font-medium text-success sm:block">
                      +{compact(bucket.income, t("cal.thousand"))}
                    </span>
                    <span aria-hidden className="h-1.5 rounded-full bg-success/70 sm:hidden" />
                    <span className="sr-only sm:hidden">
                      +{compact(bucket.income, t("cal.thousand"))}
                    </span>
                  </>
                ) : null}
                {bucket?.expense ? (
                  <>
                    <span className="hidden truncate rounded bg-destructive/12 px-1 text-[10px] font-medium text-destructive sm:block">
                      −{compact(bucket.expense, t("cal.thousand"))}
                    </span>
                    <span aria-hidden className="h-1.5 rounded-full bg-destructive/70 sm:hidden" />
                    <span className="sr-only sm:hidden">
                      −{compact(bucket.expense, t("cal.thousand"))}
                    </span>
                  </>
                ) : null}
                {dayMarkers ? (
                  <span className="mt-auto flex flex-wrap gap-0.5 pt-0.5">
                    {dayMarkers.map((marker) => (
                      <span
                        key={marker.id}
                        className={cn("size-1.5 rounded-full", MARKER_DOT[marker.kind])}
                        title={marker.title}
                      />
                    ))}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-primary" />
            {t("cal.legend.goal")}
          </span>
          <span className="flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-amber-500" />
            {t("cal.legend.budget")}
          </span>
          <span className="flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            {t("cal.legend.dividend")}
          </span>
        </div>

        {selectedBucket || selectedMarkers ? (
          <div className="mt-4 space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium">
              {format(new Date(`${selected}T00:00:00`), "d MMMM yyyy", { locale: dfLocale })}
            </p>
            {selectedMarkers?.map((marker) => (
              <div key={marker.id} className="flex items-center gap-2 text-sm">
                <span className={cn("size-2 shrink-0 rounded-full", MARKER_DOT[marker.kind])} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{marker.title}</span>
              </div>
            ))}
            {selectedBucket?.events.map((event) => (
              <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 text-sm [overflow-wrap:anywhere]">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {event.title}
                  <span className="ml-2 text-xs text-muted-foreground">{event.category}</span>
                </span>
                <span
                  className={
                    event.type === "INCOME"
                      ? "ml-auto max-w-full font-medium text-success"
                      : "ml-auto max-w-full font-medium text-destructive"
                  }
                >
                  {event.type === "INCOME" ? "+" : "−"}
                  {formatCurrency(event.amount, currency)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-center text-xs text-muted-foreground">{t("cal.footer")}</p>
        )}
      </CardContent>
    </Card>
  );
}

function compact(value: number, thousand: string) {
  if (value >= 1000) return `${Math.round(value / 1000)}${thousand}`;
  return String(Math.round(value));
}
