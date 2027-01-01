"use client";

import { ChartImage } from "@/components/charts/chart-image";
import { describeChart } from "@/components/charts/describe-chart";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import type { ChartDatum } from "@/types/finance";
import { useChartMotion } from "@/hooks/use-chart-motion";
import { chartTooltipProps } from "@/components/charts/chart-tooltip";
import { chartTokens } from "@/lib/charts/palette";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";

export function ExpenseCategoryChart({ data, onSlice, currency }: { data: ChartDatum[]; currency?: string; onSlice?: (index: number) => void }) {
  const { t } = useI18n();
  const hidden = useAmountsHidden();
  const motion = useChartMotion();
  // The hole in the middle of a ring is where the eye goes first, and it was
  // empty: the sum the slices add up to had to be looked for elsewhere on the
  // card. It belongs here.
  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <ChartImage
      className="relative h-56 w-full sm:h-64"
      description={describeChart(hidden, data, (p) =>
        `${p.name} ${formatCurrency(p.value, currency)}`
      )}
      aria-label={t("chart.aria.expenseCategory")}
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            {...motion}
            data={data}
            onClick={onSlice ? (_, index) => onSlice(index) : undefined}
            style={onSlice ? { cursor: "pointer" } : undefined}
            dataKey="value"
            nameKey="name"
            innerRadius="58%"
            outerRadius="88%"
            paddingAngle={data.length > 30 ? 0 : 1.5}
          >
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.fill ?? chartTokens.primary} />
            ))}
          </Pie>
          <Tooltip {...chartTooltipProps} formatter={(value) => formatCurrency(Number(value), currency)} />
        </PieChart>
      </ResponsiveContainer>

      <div
        data-testid="ring-total"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
      >
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {t("chart.total")}
        </span>
        <span className="num max-w-[48%] text-center text-base font-semibold [overflow-wrap:anywhere]">{formatCurrency(total, currency)}</span>
      </div>
    </ChartImage>
  );
}
