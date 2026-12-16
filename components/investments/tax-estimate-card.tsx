"use client";

import { Receipt } from "lucide-react";

import { computeInvestmentTaxEstimate } from "@/services/InvestmentTaxService";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import type { InvestmentData } from "@/types/finance";
import { CollapsibleCard } from "@/components/ui/collapsible-card";

// "If you sold now" tax estimate for the portfolio's unrealized gains. Renders
// only when there is a positive gain to tax. Clearly labelled as an estimate.
export function TaxEstimateCard({
  positions,
  rubPerUnit = 1,
  currency
}: {
  positions: InvestmentData["portfolio"];
  currency: string;
  rubPerUnit?: number;
}) {
  const { t } = useI18n();
  // Биржа даёт прибыль в рублях. База и порог должны быть в одной валюте.
  const converted = positions.map(({ pnl }) => ({ pnl: pnl / rubPerUnit }));
  const est = computeInvestmentTaxEstimate(converted, currency, rubPerUnit);
  if (!est.hasGains) return null;

  const rows: Array<{ label: string; value: string; strong?: boolean }> = [
    { label: t("inv.tax.gain"), value: formatCurrency(est.totalGain, currency) },
    { label: t("inv.tax.loss"), value: formatCurrency(est.totalLoss, currency) },
    { label: t("inv.tax.base"), value: formatCurrency(est.taxableBase, currency) },
    {
      label: t("inv.tax.estimated"),
      value: `${formatCurrency(est.estimatedTax, currency)} (${Math.round(est.effectiveRate * 100)}%)`,
      strong: true
    }
  ];

  return (
    <CollapsibleCard title={t("inv.tax.title")} icon={Receipt} storageKey="inv-tax" defaultOpen>
      <div className="space-y-3">
        <dl className="space-y-2">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 text-sm">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className={row.strong ? "font-semibold" : "tabular-nums"}>{row.value}</dd>
            </div>
          ))}
        </dl>
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
          {t("inv.tax.disclaimer")}
        </p>
      </div>
    </CollapsibleCard>
  );
}
