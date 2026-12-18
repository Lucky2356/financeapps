import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { InfoHint } from "@/components/info-hint";
import { AnimatedValue } from "@/components/ui/animated-value";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type StatTone = "default" | "success" | "warning" | "danger";

const chipTone: Record<StatTone, string> = {
  default: "bg-primary/12 text-primary",
  success: "bg-success/15 text-success",
  warning: "bg-warning/18 text-warning",
  danger: "bg-destructive/12 text-destructive"
};

// One cell of the home screen's overview grid: caption, figure, sub-caption and
// a square icon chip on the right. Two per row on a phone, four on a desktop.
export function StatTile({
  label,
  value,
  caption,
  icon: Icon,
  tone = "default",
  visual,
  href,
  hint,
  compact = false,
  loading = false
}: {
  label: string;
  value: string;
  caption?: string;
  icon?: LucideIcon;
  tone?: StatTone;
  /** Rendered in place of the icon chip — used for the health gauge. */
  visual?: ReactNode;
  /** Where the figure comes from. Given one, the whole tile is a link. */
  href?: string;
  /**
   * Ключ каталога: что это за число и откуда оно. Вопросик встаёт рядом с
   * подписью. У плитки-ссылки его нет: кнопка внутри ссылки — это нажатие,
   * которое уводит со страницы вместо того, чтобы объяснить.
   */
  hint?: string;
  /** Число ещё не прочитано — заглушка вместо него (см. HeroCard). */
  compact?: boolean;
  loading?: boolean;
}) {
  const body = (
    <>
      {/* Caption and chip share the top line; the figure below gets the full
          width of the tile, because a truncated amount is worthless. */}
      <div className="flex items-start justify-between gap-2">
        {/* Two lines, always reserved: "Доходы за месяц" does not fit one line
            in a half-width tile, and a fixed height keeps the figures on the
            same baseline across the row.
            Двух строк хватало не всем: «Прогноз через 90 дней» в плитке
            шириной в пол-экрана обрывался на «Прогноз через 90…» — обрезанным
            оказывался сам заголовок, а не пояснение под ним. Две строки
            по-прежнему зарезервированы (ряд стоит на одной базовой линии),
            третья разрешена тем, кому не хватило.
            Одно длинное слово («Накопительный») переносу не поддаётся и
            обрезалось посреди слова без многоточия: такие слова переносятся
            по слогам, а в крайнем случае — где угодно. */}
        <p className={cn("line-clamp-3 min-w-0 text-[13px] leading-[1.3] text-muted-foreground hyphens-auto [overflow-wrap:anywhere]", compact ? "sm:min-h-[2.6em]" : "min-h-[2.6em]")}>
          {label}
          {hint && !href ? <InfoHint text={hint} className="ml-1" /> : null}
        </p>
        {visual ??
          (Icon ? (
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-lg sm:size-8",
                compact ? "max-sm:hidden" : "max-[400px]:hidden",
                chipTone[tone]
              )}
            >
              <Icon className="size-[18px]" />
            </span>
          ) : null)}
      </div>
      {loading ? (
        <Skeleton data-testid="stat-skeleton" className="mt-2 h-6 w-24 sm:h-7" />
      ) : (
        <p className={cn("stat num mt-2 leading-tight [overflow-wrap:anywhere]", value.length > 11 ? "text-base sm:text-lg" : "text-lg sm:text-xl")}>
          <AnimatedValue text={value} />
        </p>
      )}
      {/* Пояснение переносится, а не обрывается. Одной строкой оно на телефоне
          превращалось в «Текущий календарн…», «Доходы минус расх…», «Цели
          требуют боль…» — то есть не говорило ничего. В отличие от суммы выше,
          обрезать которую нельзя вовсе, здесь дешевле отдать лишнюю строку:
          ряд всё равно выравнивается по самой высокой плитке. */}
      {caption ? (
        <p className={cn("mt-0.5 line-clamp-3 text-xs text-muted-foreground", compact && "max-sm:hidden")}>{caption}</p>
      ) : null}
    </>
  );

  const surface = cn("reveal rounded-xl bg-card p-3.5 transition-shadow hover:shadow-soft-sm", compact && "max-sm:py-2 max-sm:px-3");

  if (href) {
    return (
      <Link
        href={href}
        className={cn(
          surface,
          "block transition-colors hover:border-primary/40 hover:bg-foreground/[0.03]"
        )}
      >
        {body}
      </Link>
    );
  }

  return <div className={surface}>{body}</div>;
}
