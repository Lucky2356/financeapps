"use client";

import { useState } from "react";
import { paymentCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import type { InvestmentData } from "@/types/finance";

export function PurchaseHistory({
  rows,
  onUndo
}: {
  rows: InvestmentData["purchaseDebits"];
  onUndo: (id: string) => void;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  if (!rows?.length) return null;
  return (
    <details
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="rounded-xl border bg-card px-3 py-1 text-sm"
      data-testid="purchase-debits"
    >
      <summary className="cursor-pointer py-3 font-medium text-primary">
        {t("buy.history")} · {rows.length}
      </summary>
      {expanded &&
        rows.map((row) => (
          <div
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t py-3 text-sm"
          >
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <strong>
                {row.ticker} · {paymentCurrency(row.amount, "RUB")}
              </strong>
              <p className="text-muted-foreground">
                {row.accountName} · {formatDate(row.date)}
              </p>
            </div>
            {row.reversedOn ? (
              <span>
                {t("buy.done")} · {formatDate(row.reversedOn)}
              </span>
            ) : (
              <details className="max-w-md">
                <summary className="cursor-pointer py-3 text-primary">{t("buy.undo")}</summary>
                <p className="mb-2">{t("buy.warning")}</p>
                <Button type="button" onClick={() => onUndo(row.id)}>
                  {t("buy.undo")} · {paymentCurrency(row.amount, "RUB")}
                </Button>
              </details>
            )}
          </div>
        ))}
    </details>
  );
}
