"use client";

import { ChartImage } from "@/components/charts/chart-image";
import { describeChart } from "@/components/charts/describe-chart";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";

import { formatCurrency } from "@/lib/format";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { useChartMotion } from "@/hooks/use-chart-motion";
import { useMediaQuery } from "@/hooks/use-media-query";
import { chartTooltipProps } from "@/components/charts/chart-tooltip";
import { axisMoney } from "@/lib/charts/format";
import { chartAxisTick, chartGridProps, chartTokens } from "@/lib/charts/palette";
import { useI18n } from "@/lib/i18n/context";
import type { ForecastPoint } from "@/types/finance";

export function ForecastBalanceChart({ data, currency }: { data: ForecastPoint[]; currency?: string }) {
  const { t, locale } = useI18n();
  const motion = useChartMotion();
  const touch = useMediaQuery("(pointer: coarse)");
  const hidden = useAmountsHidden();
  return (
    <ChartImage
      className="h-72 w-full sm:h-80"
      description={describeChart(hidden, data, (p) =>
        `${p.label} ${formatCurrency(p.balance, currency)}`
      )}
      aria-label={t("chart.aria.forecast")}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="forecastBalance" x1="0" x2="0" y1="0" y2="1">
              <stop offset="5%" stopColor={chartTokens.primary} stopOpacity={0.35} />
              <stop offset="95%" stopColor={chartTokens.primary} stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid {...chartGridProps} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={chartAxisTick} />
          <YAxis
            tickFormatter={(value) => hidden ? "•••" : axisMoney(Number(value), locale)}
            tickLine={false}
            axisLine={false}
            tick={chartAxisTick}
            width={64}
          />
          <Tooltip {...chartTooltipProps} trigger={touch ? "click" : "hover"} formatter={(value) => formatCurrency(Number(value), currency)} />
          <ReferenceLine y={0} stroke={chartTokens.danger} strokeDasharray="4 4" />
          <Area
            {...motion}
            type="monotone"
            dataKey="balance"
            name={t("chart.series.forecast")}
            stroke={chartTokens.primary}
            strokeWidth={2}
            fill="url(#forecastBalance)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartImage>
  );
}
