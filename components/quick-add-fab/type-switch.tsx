"use client";

import { ArrowDownLeft, ArrowUpRight, ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n/context";

import type { QuickAddType } from "@/components/quick-add-fab/helpers";

/** Расход, доход или перевод — переключатель над формой. */
export function QuickAddTypeSwitch({
  type,
  onChange,
  canTransfer
}: {
  type: QuickAddType;
  onChange: (next: QuickAddType) => void;
  canTransfer: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <Label>{t("tx.type")}</Label>
      {/* Three ways to record something, one row. */}
      <div className="grid grid-cols-3 gap-2">
        <Button
          type="button"
          variant={type === "EXPENSE" ? "default" : "outline"}
          size="sm" className="min-w-0 gap-1 px-1"
          onClick={() => onChange("EXPENSE")}
        >
          <ArrowUpRight aria-hidden className="hidden min-[360px]:block" />
          {t("tx.type.expense")}
        </Button>
        <Button
          type="button"
          variant={type === "INCOME" ? "default" : "outline"}
          size="sm" className="min-w-0 gap-1 px-1"
          onClick={() => onChange("INCOME")}
        >
          <ArrowDownLeft aria-hidden className="hidden min-[360px]:block" />
          {t("tx.type.income")}
        </Button>
        <Button
          type="button"
          variant={type === "TRANSFER" ? "default" : "outline"}
          size="sm" className="min-w-0 gap-1 px-1"
          onClick={() => onChange("TRANSFER")}
          disabled={!canTransfer}
          title={!canTransfer ? t("qa.transfer.needTwo") : undefined}
        >
          <ArrowRightLeft aria-hidden className="hidden min-[360px]:block" />
          {t("tx.transfer")}
        </Button>
      </div>
    </div>
  );
}
