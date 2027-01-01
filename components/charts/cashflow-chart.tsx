"use client";

import { ChartImage } from "@/components/charts/chart-image";
import { describeChart } from "@/components/charts/describe-chart";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { MonthlyCashflowDatum } from "@/types/finance";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { useChartMotion } from "@/hooks/use-chart-motion";
import { useMediaQuery } from "@/hooks/use-media-query";
import { chartTooltipProps } from "@/components/charts/chart-tooltip";
import { axisMoney, axisMonth, tooltipMonth } from "@/lib/charts/format";
import { chartAxisTick, chartGridProps, chartTokens } from "@/lib/charts/palette";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";

export function CashflowChart({ data, currency }: { currency?: string; data: MonthlyCashflowDatum[] }) {
  const { t, locale } = useI18n();
  const motion = useChartMotion();
  const touch = useMediaQuery("(pointer: coarse)");
  const hidden = useAmountsHidden();
  return (
    <ChartImage
      className="h-72 w-full sm:h-80"
      description={describeChart(hidden, data, (p) =>
        `${tooltipMonth(p.month, locale)}. ${t("chart.series.income")} ${formatCurrency(p.income, currency)}, ${t("chart.series.expense")} ${formatCurrency(p.expense, currency)}`
      )}
      aria-label={t("chart.aria.cashflow")}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid {...chartGridProps} />
          <XAxis
            dataKey="month"
            tickFormatter={(value) => axisMonth(value, locale)}
            tickLine={false}
            axisLine={false}
            tick={chartAxisTick}
          />
          <YAxis
            tickFormatter={(value) => hidden ? "•••" : axisMoney(Number(value), locale)}
            tickLine={false}
            axisLine={false}
            tick={chartAxisTick}
            width={72}
          />
          <Tooltip
            {...chartTooltipProps}
            trigger={touch ? "click" : "hover"}
            labelFormatter={(value) => tooltipMonth(value, locale)}
            formatter={(value) => formatCurrency(Number(value), currency)}
          />
          <Bar
            {...motion}
            dataKey="income"
            name={t("chart.series.income")}
            fill={chartTokens.income}
            radius={[4, 4, 0, 0]}
          />
          <Bar
            {...motion}
            dataKey="expense"
            name={t("chart.series.expense")}
            fill={chartTokens.expense}
            radius={[4, 4, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartImage>
  );
}
