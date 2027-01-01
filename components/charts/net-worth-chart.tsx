"use client";

import { ChartImage } from "@/components/charts/chart-image";
import { describeChart } from "@/components/charts/describe-chart";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";

import type { NetWorthPoint } from "@/types/finance";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { useChartMotion } from "@/hooks/use-chart-motion";
import { chartTooltipProps } from "@/components/charts/chart-tooltip";
import { axisMoney } from "@/lib/charts/format";
import { chartAxisTick, chartGridProps, chartTokens } from "@/lib/charts/palette";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";

export function NetWorthChart({ data, currency }: { currency?: string; data: NetWorthPoint[] }) {
  const { t, locale } = useI18n();
  const motion = useChartMotion();
  const hidden = useAmountsHidden();
  return (
    <ChartImage
      className="h-64 w-full sm:h-72"
      description={describeChart(hidden, data, (p) =>
        `${p.month} ${formatCurrency(p.value, currency)}`
      )}
      aria-label={t("chart.aria.netWorth")}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chartTokens.primary} stopOpacity={0.35} />
              <stop offset="100%" stopColor={chartTokens.primary} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid {...chartGridProps} />
          <XAxis dataKey="month" tickLine={false} axisLine={false} tick={chartAxisTick} />
          <YAxis
            tickFormatter={(value) => hidden ? "•••" : axisMoney(Number(value), locale)}
            tickLine={false}
            axisLine={false}
            tick={chartAxisTick}
            width={64}
          />
          <Tooltip
            {...chartTooltipProps}
            formatter={(value) => formatCurrency(Number(value), currency)}
            labelFormatter={(label) => t("chart.month", { label: String(label) })}
          />
          <Area
            {...motion}
            type="monotone"
            dataKey="value"
            name={t("chart.series.netWorth")}
            stroke={chartTokens.primary}
            strokeWidth={2}
            fill="url(#netWorthFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartImage>
  );
}
