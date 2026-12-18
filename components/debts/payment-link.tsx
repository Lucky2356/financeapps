"use client";

import { useState } from "react";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { useI18n } from "@/lib/i18n/context";
import { formatCurrency } from "@/lib/format";
import type { LiabilitiesPageData } from "@/lib/data";
import type { TransactionRow } from "@/types/finance";

const EMPTY: LiabilitiesPageData = { source: "database", currency: "RUB", liabilities: [], total: 0 };

export function PaymentLink({ categoryId, previous, restored }: {
  restored?: boolean;
  categoryId: string;
  previous?: Pick<TransactionRow, "liabilityId" | "category">;
}) {
  const { t } = useI18n();
  const { data, ready } = useApiPageData<"/debts">(EMPTY, "/debts");
  const [choice, setChoice] = useState<string>();
  const current = previous?.liabilityId;
  const same = previous?.category.id === categoryId;
  const matches = data.liabilities.filter(d =>
    (same && d.id === current) || (d.paymentCategoryId === categoryId && !d.settledAt && d.balance > 0)
  );
  if (!ready) return (
    <select required aria-label={t("ux.payment")} className="h-10 w-full rounded-md bg-muted text-sm">
      <option value="">{t("ux.checking")}</option>
    </select>
  );
  if (!matches.length && !current) return null;
  const initial = restored || (current && !same) ? "?"
    : same ? current ?? "" : matches.length === 1 ? matches[0].id : "?";
  const value = choice ?? initial;
  const unavailable = value && value !== "none" && value !== "?" && !matches.some(d => d.id === value);
  return (
    <div className="min-w-0 space-y-1.5 rounded-lg border border-primary/30 bg-primary/5 p-3 sm:col-span-full">
      <label className="block text-sm font-medium">
        {t("ux.payment")}
        <select
          name="paymentLink" required
          className="mt-1 block h-11 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
          value={unavailable || value === "?" ? "" : value || "none"}
          onChange={event => setChoice(event.target.value)}
        >
          <option value="" disabled>{t("ux.choose")}</option>
          <option value="none">{t("ux.none")}</option>
          {matches.map(d => (
            <option key={d.id} value={d.id}>{d.name} · {formatCurrency(d.balance, d.currency)}</option>
          ))}
        </select>
      </label>
      {unavailable || value === "?" ? <p className="text-sm text-warning">{t("ux.linkChanged")}</p> : null}
      {value && value !== "none" && value !== "?" && !unavailable ?
        <p className="text-xs text-muted-foreground">{t("ux.repay")}</p> : null}
    </div>
  );
}
