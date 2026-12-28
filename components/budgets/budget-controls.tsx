"use client";

import { format, subMonths } from "date-fns";
import { enUS, ru } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n/context";
import { cn, percent } from "@/lib/utils";

export function BudgetMonthPicker({
  month,
  onChange
}: {
  month: string;
  onChange: (month: string) => void;
}) {
  const { t, locale } = useI18n();
  const today = new Date();
  const options = Array.from({ length: 7 }, (_, index) => {
    const date = subMonths(today, 6 - index);
    return {
      value: format(date, "yyyy-MM"),
      label: format(date, "LLL yyyy", { locale: locale === "en" ? enUS : ru })
    };
  });
  const index = options.findIndex((option) => option.value === month);
  const previous = options[index - 1];
  const next = options[index + 1];

  return (
    <div className="flex w-full items-center gap-1 rounded-xl bg-muted/60 p-1 sm:w-auto">
      <Button
        variant="ghost"
        size="icon"
        className="size-10 shrink-0"
        disabled={!previous}
        onClick={() => previous && onChange(previous.value)}
        aria-label={t("bud.prevMonth")}
      >
        <ChevronLeft />
      </Button>
      <Select value={month} onValueChange={onChange}>
        <SelectTrigger
          aria-label={t("plan.month")}
          className="h-auto min-h-10 min-w-0 flex-1 justify-center gap-1 border-transparent bg-card px-1 font-medium sm:min-w-32 [&>span]:line-clamp-none"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="ghost"
        size="icon"
        className="size-10 shrink-0"
        disabled={!next}
        onClick={() => next && onChange(next.value)}
        aria-label={t("bud.nextMonth")}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}

// Only the bar stops at 100%. The API's legacy progress caps at 140%,
// so compute from the actual money and never round a near miss to 100%.
export function BudgetProgress({
  spent,
  limit,
  label,
  summary = false
}: {
  spent: number;
  limit: number;
  label: string;
  summary?: boolean;
}) {
  const { t, locale } = useI18n();
  if (limit <= 0) return <span className="text-xs text-muted-foreground">{t("bud.noLimit")}</span>;
  const actual = percent(spent, limit);
  const rounded = Number(actual.toFixed(1));
  const formatted =
    rounded === 100 && spent !== limit
      ? spent < limit
        ? "<100"
        : ">100"
      : rounded.toLocaleString(locale);
  const exceeded = spent > limit;
  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <Progress
        aria-label={label}
        aria-valuetext={formatted + "%"}
        value={actual}
        className={cn("min-w-0 flex-1 bg-foreground/10", summary ? "h-2.5" : "h-1.5")}
        indicatorClassName={exceeded ? "bg-destructive" : actual >= 90 ? "bg-warning" : undefined}
      />
      <span
        className={cn(
          "num max-w-[65%] text-right text-xs font-medium [overflow-wrap:anywhere]",
          summary ? "text-primary sm:text-sm" : "min-w-12 text-muted-foreground",
          exceeded && "font-semibold text-destructive"
        )}
      >
        {summary ? t("bud.used", { percent: formatted }) : formatted + "%"}
      </span>
    </div>
  );
}
