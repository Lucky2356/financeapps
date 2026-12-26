"use client";
import { useConfirm } from "@/components/ui/confirm-dialog";

// «Это перевод?» после импорта и в «Данных»: пары операций, похожие на перевод между
// своими счетами (lib/transactions/transfer-pairs.ts). Связать — и они перестают
// считаться доходом и тратой; «Нет» — и пара больше не предлагается на этом
// устройстве.

import { ArrowRightLeft, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { apiClient } from "@/lib/api/client";
import { formatCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { readMine, writeMine } from "@/lib/storage/mine";
import type { TransferPair } from "@/lib/transactions/transfer-pairs";
import { cn } from "@/lib/utils";

export const TRANSFER_PAIRS_DISMISSED_KEY = "transfer-pairs-dismissed";
const DISMISSED_LIMIT = 300;

function readDismissed(): string[] {
  try {
    const list: unknown = JSON.parse(readMine(TRANSFER_PAIRS_DISMISSED_KEY) ?? "[]");
    return Array.isArray(list)
      ? list.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export function TransferPairsCard({ latest = false }: { latest?: boolean }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [dismissed, setDismissed] = useState<string[]>(readDismissed);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const { data, reload, ready, failed } = useApiPageData(
    { pairs: [], currencies: {} },
    `/transfer-pairs?latest=${latest ? 1 : 0}&dismissed=${encodeURIComponent(dismissed.join(","))}`
  );
  const [limit, setLimit] = useState(20);
  const pairs = data.pairs ?? [];
  const shown = useRef(false);
  useEffect(() => {
    if (latest && ready && pairs.length && !shown.current) {
      shown.current = true;
      document.getElementById("review-transfers")?.scrollIntoView({ block: "start" });
    }
  }, [latest, ready, pairs.length]);
  if (failed)
    return (
      <Button variant="outline" onClick={() => void reload()}>
        {t("error.retry")}
      </Button>
    );
  if (pairs.length === 0)
    return latest ? null : (
      <p className="p-3 text-sm text-muted-foreground" role="status">
        {t(ready ? "pairs.empty" : "loading.generic")}
      </p>
    );

  function dismiss(key: string) {
    const next = [...dismissed.filter((item) => item !== key), key].slice(-DISMISSED_LIMIT);
    writeMine(TRANSFER_PAIRS_DISMISSED_KEY, JSON.stringify(next));
    setDismissed(next);
  }

  /** Все пары разом: по одной их связывали десятками нажатий. */
  async function linkAll() {
    if (
      !(await confirm({
        title: t("tp.linkAll"),
        description: t("tp.hint"),
        confirmLabel: t("tp.linkAll")
      }))
    )
      return;
    setBusy("all");
    let linked = 0;
    try {
      for (const pair of pairs) {
        await apiClient.post("/transactions", {
          action: "linkTransfer",
          expenseId: pair.expense.id,
          incomeId: pair.income.id
        });
        linked += 1;
      }
      toast.success(t("tp.linkedAll", { count: linked }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("tx.toast.saveError"));
    } finally {
      setBusy(null);
      await reload();
    }
  }

  async function link(pair: TransferPair) {
    setBusy(pair.key);
    try {
      await apiClient.post("/transactions", {
        action: "linkTransfer",
        expenseId: pair.expense.id,
        incomeId: pair.income.id
      });
      toast.success(t("tp.linked"));
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("tx.toast.saveError"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card data-testid="transfer-pairs">
      <CardContent className="space-y-3 p-4">
        <button
          type="button"
          className="flex w-full items-center gap-3 text-left"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <ArrowRightLeft className="size-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{t("tp.title", { count: pairs.length })}</span>
            <span className="block text-sm text-muted-foreground">
              {t(latest ? "pairs.import" : "tp.hint")}
            </span>
          </span>
          <ChevronDown
            className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
          />
        </button>
        {open && pairs.length > 1 && pairs.length <= limit ? (
          <Button
            type="button"
            size="sm"
            disabled={busy !== null}
            onClick={() => void linkAll()}
            data-testid="transfer-pairs-link-all"
          >
            {t("tp.linkAll")}
          </Button>
        ) : null}
        {open ? (
          <ul className="stagger divide-y rounded-lg border">
            {pairs.slice(0, limit).map((pair) => (
              <li
                key={pair.key}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2"
                data-testid="transfer-pair"
              >
                <div className="min-w-0 flex-1 basis-44 text-sm [overflow-wrap:anywhere]">
                  <p className="font-medium tabular-nums">
                    {formatCurrency(
                      pair.expense.amount,
                      data.currencies?.[pair.expense.account.id]
                    )}{" "}
                    · {pair.expense.account.label} → {pair.income.account.label}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(pair.expense.date)}
                    {pair.expense.description ? ` · ${pair.expense.description}` : ""}
                    {pair.income.description && pair.income.description !== pair.expense.description
                      ? ` / ${pair.income.description}`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy === pair.key}
                    onClick={() => void link(pair)}
                    data-testid="transfer-pair-link"
                  >
                    {t("tp.link")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => dismiss(pair.key)}
                    data-testid="transfer-pair-dismiss"
                  >
                    {t("tp.dismiss")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {open && limit < pairs.length && (
          <Button variant="outline" onClick={() => setLimit(limit + 20)}>
            {t("tx.preview", { n: Math.min(20, pairs.length - limit) })}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
