"use client";

import { ReceiptText } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ReceiptPhotoDialog } from "@/components/transactions/receipt-photo-dialog";
import { useAiSettings } from "@/hooks/use-ai-settings";
import { areAmountsHidden } from "@/lib/preferences";
import { useI18n } from "@/lib/i18n/context";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useConfirm } from "@/components/ui/confirm-dialog";
import type { TransactionsPageData } from "@/lib/data";
import { useConfirmFutureDate } from "@/hooks/use-confirm-future-date";
import { EmptyState } from "@/components/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";

import { BulkActionsBar } from "@/components/transactions/transaction-manager/bulk-bar";
import { makeRowAmount } from "@/components/transactions/transaction-manager/helpers";
import { TransactionListHeader } from "@/components/transactions/transaction-manager/list-header";
import { TransactionPagination } from "@/components/transactions/transaction-manager/pagination";
import { TransactionCards } from "@/components/transactions/transaction-manager/transaction-cards";
import { TransactionDialog } from "@/components/transactions/transaction-manager/transaction-dialog";
import { TransactionTable } from "@/components/transactions/transaction-manager/transaction-table";
import { useBulkActions } from "@/components/transactions/transaction-manager/use-bulk-actions";
import { useTransactionListView } from "@/components/transactions/transaction-manager/use-list-view";
import { useTransactionRowActions } from "@/components/transactions/transaction-manager/use-row-actions";
import { useTransactionSelection } from "@/components/transactions/transaction-manager/use-selection";
import {
  TransactionsDataProvider,
  useSharedTransactionsData,
  useTransactionsPage
} from "@/components/transactions/transaction-manager/data-context";

// Части экрана лежат в ./transaction-manager/: здесь только сборка.
//
// Данные списка — в общем хранилище (см. data-context.tsx). Если экран его не
// завёл, список заводит свою копию сам.
export function TransactionManager({ data }: { data: TransactionsPageData }) {
  const shared = useSharedTransactionsData();
  if (shared) return <TransactionList />;
  return (
    <TransactionsDataProvider data={data}>
      <TransactionList />
    </TransactionsDataProvider>
  );
}

// Порядок хуков важен: эффекты загрузки списка идут раньше сброса выделения.
function TransactionList() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const aiSettings = useAiSettings();
  const searchParams = useSearchParams();
  const paramsString = searchParams.toString();
  const { run, pending: isMutating } = useApiMutation();
  const confirm = useConfirm();
  const confirmFutureDate = useConfirmFutureDate();
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const { pageData, loadTransactions } = useTransactionsPage();
  const { visibleTransactions, sort, sortLabel, changeSort, dayStarts, totals, net, matched } =
    useTransactionListView({ pageData, searchParams, paramsString, router, t });
  const { selectedIds, allVisibleSelected, toggleSelect, toggleSelectAll, clearSelection } =
    useTransactionSelection(visibleTransactions, paramsString);
  const rowAmount = makeRowAmount(pageData.accounts, pageData.currency);

  async function refresh() {
    await loadTransactions(true);
    router.refresh();
  }

  const { editingTransaction, setEditingTransaction, submitTransaction, removeTransaction } =
    useTransactionRowActions({
      pageData,
      run,
      confirm,
      confirmFutureDate,
      t,
      rowAmount,
      refresh
    });
  const focusId = searchParams.get("focusTx");
  useEffect(() => {
    if (!focusId) return;
    const row = pageData.transactions.find((item) => item.id === focusId);
    if (!row) return;
    const frame = requestAnimationFrame(() => {
      const match = Array.from(document.querySelectorAll<HTMLElement>("[data-ledger-row]")).find(el => el.dataset.ledgerRow === row.id && el.offsetWidth);
      match?.scrollIntoView?.({ block: "center" });
      match?.classList.add("flash-new");
      // Selecting a search result is not consent to reveal a masked amount.
      if (!areAmountsHidden()) setEditingTransaction(row);
      const params = new URLSearchParams(paramsString);
      params.delete("focusTx");
      router.replace("/transactions?" + params, { scroll: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusId, pageData.transactions, paramsString, router, setEditingTransaction]);
  const bulk = useBulkActions({
    pageData,
    visibleTransactions,
    selectedIds,
    clearSelection,
    confirm,
    aiSettings,
    t,
    locale,
    refresh
  });

  return (
    <div className="space-y-4">
      <Card>
        <TransactionListHeader
          pageData={pageData}
          visibleCount={matched}
          totals={totals}
          net={net}
          sort={sort}
          sortLabel={sortLabel}
          onSortChange={changeSort}
        />
        <CardContent>
          {visibleTransactions.length === 0 ? (
            <>
              <EmptyState
                icon={ReceiptText}
                title={t("tx.empty.title")}
                description={t("tx.empty.desc")}
              />
              {/* Пустая страница не первая — кнопки листания остаются: без них
                  с неё некуда было уйти, кроме как править адрес руками. */}
              {pageData.pagination.page > 1 ? (
                <TransactionPagination data={pageData} searchParams={searchParams} />
              ) : null}
            </>
          ) : (
            <>
              {selectedIds.size > 0 ? (
                <BulkActionsBar
                  selectedCount={selectedIds.size}
                  categories={pageData.categories}
                  bulkCategory={bulk.bulkCategory}
                  onBulkCategoryChange={bulk.setBulkCategory}
                  bulkPending={bulk.bulkPending}
                  aiEnabled={aiSettings?.aiEnabled}
                  onCategorize={bulk.bulkCategorize}
                  onApplyRules={bulk.bulkApplyRules}
                  onAiCategorize={bulk.bulkAiCategorize}
                  onDelete={bulk.bulkDelete}
                  onClear={clearSelection}
                />
              ) : null}
              <TransactionTable
                dayStarts={dayStarts}
                transactions={visibleTransactions}
                selectedIds={selectedIds}
                allVisibleSelected={allVisibleSelected}
                onToggleSelectAll={toggleSelectAll}
                onToggleSelect={toggleSelect}
                rowAmount={rowAmount}
                isMutating={isMutating}
                onPhoto={setPhotoFor}
                onEdit={setEditingTransaction}
                onRemove={removeTransaction}
              />

              <TransactionCards
                transactions={visibleTransactions}
                dayStarts={dayStarts}
                selectedIds={selectedIds}
                onToggleSelect={toggleSelect}
                rowAmount={rowAmount}
                isMutating={isMutating}
                onPhoto={setPhotoFor}
                onEdit={setEditingTransaction}
                onRemove={removeTransaction}
              />
              <TransactionPagination data={pageData} searchParams={searchParams} />
            </>
          )}
        </CardContent>
      </Card>

      <ReceiptPhotoDialog
        transactionId={photoFor}
        onClose={() => setPhotoFor(null)}
        onChanged={() => void refresh()}
      />

      {/* Single controlled dialog for editing any transaction */}
      <Dialog
        open={editingTransaction !== null}
        onOpenChange={(open) => {
          if (!open) setEditingTransaction(null);
        }}
      >
        {editingTransaction && (
          <TransactionDialog
            title={t("tx.edit")}
            description={t("tx.edit.desc")}
            data={pageData}
            transaction={editingTransaction}
            pending={isMutating}
            onRepeat={() => setEditingTransaction(null)}
            onSubmit={submitTransaction}
            onRefsReload={() => loadTransactions(true)}
          />
        )}
      </Dialog>
    </div>
  );
}
