"use client";

import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useId, useRef, useState } from "react";
import { Ellipsis, Paperclip, Pencil, Trash2 } from "lucide-react";

import { formatCurrency, formatDate } from "@/lib/format";
import { displayDescription } from "@/lib/transactions/transfers";
import { useI18n } from "@/lib/i18n/context";
import type { DayGroup } from "@/lib/transactions/day-groups";
import { cn } from "@/lib/utils";

import { DayHeader } from "@/components/transactions/transaction-manager/day-header";
import {
  isJustAdded,
  type TransactionRow
} from "@/components/transactions/transaction-manager/helpers";

type CardProps = {
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  rowAmount: (transaction: TransactionRow) => string;
  isMutating: boolean;
  onPhoto: (id: string) => void;
  onEdit: (transaction: TransactionRow) => void;
  onRemove: (transaction: TransactionRow) => Promise<void>;
};

/** Список операций карточками — на телефоне и в узком окне ПК. */
export function TransactionCards({
  transactions,
  dayStarts,
  ...card
}: CardProps & {
  transactions: TransactionRow[];
  dayStarts: Map<string, DayGroup<TransactionRow>>;
}) {
  // Заголовки дней есть только при порядке по дате (см. use-list-view.ts).
  // Тогда каждый день — своя обёртка: заголовок прилипает под шапкой, пока
  // листаешь именно этот день, и уходит вместе с его последней карточкой.
  if (dayStarts.size === 0) {
    return (
      <div className="min-[1200px]:hidden">
        {transactions.map((transaction) => (
          <TransactionCard key={transaction.id} transaction={transaction} showDate {...card} />
        ))}
      </div>
    );
  }

  const days: Array<{ group: DayGroup<TransactionRow> | undefined; rows: TransactionRow[] }> = [];
  for (const transaction of transactions) {
    const group = dayStarts.get(transaction.id);
    const current = days[days.length - 1];
    if (group || !current) days.push({ group, rows: [transaction] });
    else current.rows.push(transaction);
  }

  return (
    <div className="space-y-3 min-[1200px]:hidden">
      {days.map(({ group, rows }) => (
        <section key={rows[0].id} data-testid="day-group" className="mt-3 first:mt-0">
          {group ? <DayHeader group={group} /> : null}
          {rows.map((transaction) => (
            // Дата уже в заголовке дня — в карточке её не повторяем.
            <TransactionCard
              key={transaction.id}
              transaction={transaction}
              showDate={false}
              {...card}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

function TransactionCard({
  transaction,
  showDate,
  selectedIds,
  onToggleSelect,
  rowAmount,
  isMutating,
  onPhoto,
  onEdit,
  onRemove
}: CardProps & { transaction: TransactionRow; showDate: boolean }) {
  const { t } = useI18n();
  const swipeHint = useId();
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const note = displayDescription(transaction.description);
  const description = transaction.liabilityName === note ? "" : note;
  const stackAmount = transaction.baseAmount !== undefined || rowAmount(transaction).length > 13;

  return (
    <div className="ledger-entry relative overflow-hidden border-b last:border-b-0">
      {offset > 0 && <span aria-hidden className="absolute inset-y-0 right-0 flex w-16 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Pencil className="size-5" /></span>}
    <div
      data-testid="tx-card" data-ledger-row={transaction.id}
      onTouchStart={event => {
        const first = event.touches[0];
        touch.current = event.touches.length === 1 && !isMutating &&
          event.currentTarget.contains(event.target as Node) &&
          !(event.target as Element).closest("label,input,[aria-haspopup]")
          ? { x: first.clientX, y: first.clientY } : null;
      }}
      onTouchMove={event => {
        const start = touch.current;
        if (!start) return;
        const point = event.touches[0];
        const dx = start.x - point.clientX;
        if (event.touches.length !== 1 || Math.abs(start.y - point.clientY) > Math.max(12, dx * 0.55)) {
          touch.current = null;
          setOffset(0);
        } else setOffset(dx > 10 ? Math.min(68, dx) : 0);
      }}
      onTouchCancel={() => { touch.current = null; setOffset(0); }}
      onTouchEnd={event => {
        const start = touch.current;
        touch.current = null;
        setOffset(0);
        const point = event.changedTouches[0];
        if (start && point && !isMutating && start.x - point.clientX >= 60 &&
            Math.abs(start.y - point.clientY) < 36) {
          if (event.cancelable) event.preventDefault();
          onEdit(transaction);
        }
      }}
      style={offset ? { transform: `translateX(-${offset}px)` } : undefined}
      className={cn(
        "relative flex touch-pan-y touch-pinch-zoom items-stretch gap-1 bg-card py-1.5 pr-1",
        stackAmount && "flex-wrap",
        isJustAdded(transaction) && "flash-new"
      )}
    >
      <label className="flex w-10 shrink-0 cursor-pointer justify-center pt-1.5">
        <input
          type="checkbox"
          className="size-4 rounded accent-[hsl(var(--primary))]"
          disabled={transaction.investmentSale}
          checked={selectedIds.has(transaction.id)}
          onChange={() => onToggleSelect(transaction.id)}
          aria-label={t("tx.bulk.selectRow")}
        />
      </label>
      {/* The body of the row opens the editor — correcting an amount is the
          most common thing done here, and hunting for a pencil on a phone is a
          poor way to start it. */}
      <button
        type="button"
        onClick={() => onEdit(transaction)}
        aria-label={t("common.edit")}
        aria-describedby={swipeHint}
        className="min-w-0 flex-1 py-0.5 text-left"
      >
        <span className="sr-only" id={swipeHint}>{t("rev.swipe")}</span>
        <p className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]">{transaction.category.label}</p>
        {/* Обрезается название счёта, а не дата: одной строкой на телефоне
            пропадало и то и другое сразу — «05 сент. 2026 · Дебетовая ка…».
            Дата короткая и всегда одной длины, ей место есть. */}
        <p className="flex min-w-0 gap-1 text-xs text-muted-foreground">
          {showDate ? (
            <>
              <span className="shrink-0">{formatDate(transaction.date)}</span>
              <span aria-hidden>·</span>
            </>
          ) : null}
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{transaction.account.label}</span>
        </p>
        {(description || transaction.liabilityId || transaction.investmentSale || transaction.original) && (
          <span className="mt-0.5 line-clamp-2 text-[13px] [overflow-wrap:anywhere] text-muted-foreground">
            {[
              transaction.liabilityId && (transaction.liabilityName || t("ux.payment")),
              transaction.investmentSale && t("rev.sale"),
              transaction.original && formatCurrency(transaction.original.amount, transaction.original.currency),
              description
            ].filter(Boolean).join(" · ")}
          </span>
        )}
        {(transaction.tags?.length || transaction.splitGroupId) && (
          <span className="mt-1 flex flex-wrap gap-1 [overflow-wrap:anywhere]">
            {transaction.splitGroupId ? (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">
                {t("tx.split.badge")}
              </span>
            ) : null}
            {transaction.tags?.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary"
              >
                #{tag}
              </span>
            ))}
          </span>
        )}
      </button>
      <div className={cn("flex shrink-0 justify-between", stackAmount
        ? "w-full items-center pl-11"
        : "flex-col items-end")}>
        <p
          className={cn(
            "num pt-0.5 font-semibold",
            stackAmount ? "min-w-0 text-left [overflow-wrap:anywhere]" : "px-2 text-right",
            transaction.type === "INCOME" && "text-success"
          )}
        >
          {transaction.type === "INCOME" ? "+" : "-"}
          {rowAmount(transaction)}
        </p>
        <Dialog>
          <DialogTrigger asChild>
            <button type="button" className="flex h-10 min-w-11 items-center justify-center gap-1 rounded-md text-muted-foreground hover:bg-muted" aria-label={t("ux.actions")}>
              {transaction.photo ? <Paperclip className="size-4 text-primary" /> : null}
              <Ellipsis className="size-5" />
            </button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{transaction.category.label} · {rowAmount(transaction)}</DialogTitle></DialogHeader>
            <DialogClose asChild>
              <button type="button" data-testid="tx-photo-mobile" className="flex min-h-11 items-center gap-3 rounded-lg bg-muted px-3"
                onClick={() => onPhoto(transaction.id)}>
                <Paperclip className="size-4" />{transaction.photo ? t("photo.has") : t("photo.attach")}
              </button>
            </DialogClose>
            <DialogClose asChild>
              <button type="button" disabled={isMutating} className="flex min-h-11 items-center gap-3 rounded-lg border px-3 text-destructive"
                onClick={() => void onRemove(transaction)}>
                <Trash2 className="size-4" />{t("common.delete")}
              </button>
            </DialogClose>
          </DialogContent>
        </Dialog>
      </div>
    </div>
    </div>
  );
}
