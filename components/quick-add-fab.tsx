"use client";

import { toast } from "sonner";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { PaymentLink } from "@/components/debts/payment-link";

import { useState } from "react";
import { Plus, ScanLine } from "lucide-react";

import { FavoriteChips } from "@/components/transactions/favorite-chips";
import { FAB_RING } from "@/components/ui/fab";
import { cn } from "@/lib/utils";
import { usePathname, useRouter } from "next/navigation";

import { quickDates } from "@/lib/transactions/quick-dates";
import { ReceiptPhotoDialog } from "@/components/transactions/receipt-photo-dialog";
import { cameraPossible } from "@/lib/sync/scan-qr";
import { useConfirmFutureDate } from "@/hooks/use-confirm-future-date";
import { useI18n } from "@/lib/i18n/context";

import { FamilyFields } from "@/components/family/family-fields";
import { AmountInput } from "@/components/ui/amount-input";
import { CategoryOptionLabel } from "@/components/category-option";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import {
  keepChoice,
  NewAccountDialog,
  NewCategoryDialog
} from "@/components/transactions/quick-create";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/ui/field-label";
import { Label } from "@/components/ui/label";

import { categoryShortcuts, type AccountOption, type CategoryOption } from "@/components/quick-add-fab/helpers";
import {
  CashbackHint,
  CleanedDescriptionNote,
  DraftBanner,
  LimitHint,
  TripHint
} from "@/components/quick-add-fab/hints";
import { SplitPartsEditor } from "@/components/quick-add-fab/split-parts-editor";
import { ExchangeField } from "@/components/quick-add-fab/exchange-field";
import { CURRENCY_CODES } from "@/lib/currency";
import { TransferToAccountField } from "@/components/quick-add-fab/transfer-fields";
import { QuickAddTypeSwitch } from "@/components/quick-add-fab/type-switch";
import { useQuickAddDraft } from "@/components/quick-add-fab/use-quick-add-draft";
import { useQuickAddForm } from "@/components/quick-add-fab/use-quick-add-form";
import { useQuickAddHints } from "@/components/quick-add-fab/use-quick-add-hints";
import { useQuickAddOpen } from "@/components/quick-add-fab/use-quick-add-open";
import { useQuickAddSubmit } from "@/components/quick-add-fab/use-quick-add-submit";
import { useQuickAddSuggestions } from "@/components/quick-add-fab/use-quick-add-suggestions";

export { splitRemainder } from "@/components/quick-add-fab/helpers";

// Части окна лежат в ./quick-add-fab/: поля и их состояние, открытие, черновик,
// подсказки, разбор описания и запись. Здесь — сборка и разметка окна.
export function QuickAddFab({
  accounts,
  categories
}: {
  accounts: AccountOption[];
  categories: CategoryOption[];
}) {
  const router = useRouter();
  // На «Таблице» плавающей кнопки нет: она садилась ровно на прибитый к правому
  // краю столбец «Итог» и закрывала его нижние клетки. Запись операции там
  // остаётся — клавишами Alt+N и через поиск (Ctrl+K).
  const onSheet = usePathname()?.startsWith("/sheet") ?? false;
  const confirmFutureDate = useConfirmFutureDate();
  const { t } = useI18n();
  const form = useQuickAddForm({ accounts, categories });
  const {
    open,
    setOpen,
    type,
    accountId,
    setAccountId,
    toAccountId,
    setToAccountId,
    categoryId,
    setCategoryId,
    showNewAccount,
    setShowNewAccount,
    showNewCategory,
    setShowNewCategory,
    setManualCategory,
    autoSuggested,
    setAutoSuggested,
    amount,
    setAmount,
    splitParts,
    setSplitParts,
    description,
    date,
    setDate,
    tags,
    setTags,
    cleanedDescription,
    photoFor,
    setPhotoFor,
    skipTrip,
    setSkipTrip,
    restored,
    reloadRefs,
    activeAccounts,
    filteredCategories,
    changeType,
    pickCategory
  } = form;
  const shortcuts = open && !splitParts.length ? categoryShortcuts(filteredCategories, form.ledger, type) : [];
  const sourceCurrency = activeAccounts.find(a => a.id === accountId)?.currency;
  const review = form.reviewCurrency !== null;
  const needsAccount = review && (!sourceCurrency ||
    (type === "TRANSFER" && !activeAccounts.some(a => a.id === toAccountId && a.id !== accountId)));
  const needsCategory = restored && type !== "TRANSFER" && !filteredCategories.some(c => c.id === categoryId);
  const { openDialog, scanReceipt, preserveDraft, suggestion } = useQuickAddOpen({ form, t });
  const { betterCard, tripHere, limitNote } = useQuickAddHints(form);
  const { markRecorded, startOver, closing, closeWithDraft, failed, discardChanges } =
    useQuickAddDraft(form, preserveDraft || Boolean(suggestion));
  const amountsHidden = useAmountsHidden();
  function leaveEntry() {
    suggestion?.keep?.({ type, amount, description, date, accountId, toAccountId, categoryId,
      tags, entryCurrency: form.entryCurrency, rateOverride: form.rateOverride, splitParts });
    void closeWithDraft();
  }
  const blocked = closing || needsAccount || needsCategory;
  const [details, setMore] = useState<boolean | null>(null);
  if (!open && details !== null) setMore(null);
  const more = details ?? Boolean(description || tags);
  const { handleSubmit, busy } = useQuickAddSubmit({
    form,
    confirmFutureDate,
    t,
    markRecorded: async (...ids) => {
      if (suggestion) {
        try { await suggestion.recorded(...ids); } catch { toast.warning(t("bank.cleanup")); }
      } else await markRecorded();
    },
    router
  });
  const { onDescriptionChange } = useQuickAddSuggestions(form);

  return (
    <>
      <button
        type="button"
        // Hidden on a phone: the bottom bar carries the round add button there,
        // and two of them would compete. Desktop has no bottom bar, so it stays.
        //
        // The ring is the whole trick. A plain circle sitting on top of a table
        // dissolved into whatever was under it; a ring in the page colour cuts
        // a clean hole around the button, so it reads as floating above the
        // screen on any background and in either theme.
        className={cn(
          FAB_RING,
          "fixed bottom-6 right-2.5 z-40 hidden size-[52px] !px-0",
          !onSheet && "md:flex"
        )}
        onClick={() => void openDialog()}
        aria-label={t("qa.fabAria")}
      >
        <Plus className="size-6 shrink-0" strokeWidth={2.2} />
      </button>

      <Dialog open={open} onOpenChange={next => {
        if (next) setOpen(true);
        else if (!busy) leaveEntry();
      }}>
        <DialogContent className="grid-rows-[auto_minmax(0,1fr)_auto] gap-3 max-sm:p-4">
          <DialogHeader>
            <DialogTitle>{t("qa.title")}</DialogTitle>
            {failed && (
              <div role="alert" className="grid gap-1 text-sm text-destructive">
                {t("qa.draft.failed")}
                <Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal" disabled={busy || closing} onClick={discardChanges}>
                  {t("qa.draft.closeUnsaved")}
                </Button>
              </div>
            )}
          </DialogHeader>
          <div className="-mx-1 grid min-h-0 min-w-0 gap-3 overflow-y-auto overscroll-contain px-1 py-1">
          <div className="grid gap-2">
            {restored ? <DraftBanner onDiscard={startOver} /> : null}
            {review && (
              <p role="alert" className="rounded-xl border p-3 text-sm">
                {form.reviewCurrency
                  ? t("qa.draft.checkAccount", { currency: form.reviewCurrency })
                  : t("qa.draft.unknownCurrency")}
              </p>
            )}
            {preserveDraft && <p role="status" className="text-sm text-muted-foreground">{t("qa.draft.kept")}</p>}
            <QuickAddTypeSwitch
              type={type}
              onChange={changeType}
              canTransfer={activeAccounts.length >= 2}
            />

            <form id="quick-entry" onSubmit={blocked ? event => event.preventDefault() : handleSubmit} className="quick-entry-grid grid min-w-0 gap-2">
              <div className="space-y-2">
                <Label htmlFor="fab-amount">{t("common.amount")}</Label>
                <div className="quick-amount-row grid items-center gap-2">
                <AmountInput
                  id="fab-amount"
                  name="amount"
                  step="0.01"
                  min="0.01"
                  placeholder="0.00"
                  autoFocus
                  required
                  value={amount}
                  onValueChange={setAmount}
                />
                {type === "TRANSFER" ? <span className="text-sm font-medium">{sourceCurrency || form.reviewCurrency}</span> : (
                  <Select value={form.entryCurrency || sourceCurrency || "RUB"}
                    onValueChange={keepChoice(value => {
                      form.setEntryCurrency(value);
                    })}>
                    <SelectTrigger id="fab-currency" aria-label={t("fx.entry")} className="w-[5.5rem]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CURRENCY_CODES.map(code => <SelectItem key={code} value={code}>{code}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
                </div>
              </div>

              {/* Category — a transfer has none: the money does not leave the
                household, it changes pocket. «+ Новая» opens its own small
                dialog (NewCategoryDialog) over this one. */}
              <div className={type === "TRANSFER" ? "hidden" : "space-y-2"}>
                <div className="flex items-center justify-between">
                  <Label htmlFor="fab-category">{t("common.category")}</Label>
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    onClick={() => setShowNewCategory(true)}
                  >
                    {t("tx.dialog.newCategory")}
                  </button>
                </div>
                {needsCategory && (
                  <p role="alert" id="fab-category-help" className="text-sm text-destructive">
                    {t("qa.draft.chooseCategory")}
                  </p>
                )}
                <Select value={categoryId} onValueChange={keepChoice(pickCategory)}>
                  <SelectTrigger id="fab-category" aria-describedby={needsCategory ? "fab-category-help" : undefined}>
                    <SelectValue placeholder={t("ai.selectCategory")} />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        <CategoryOptionLabel label={c.label} color={c.color} icon={c.icon} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {shortcuts.length > 0 && (
                  <div className="flex min-w-0 gap-1.5" role="group" aria-label={t("qa.shortcut")} data-testid="quick-categories">
                    {shortcuts.map(c => (
                      <button key={c.id} type="button" aria-pressed={categoryId === c.id} title={c.label}
                        onClick={() => pickCategory(c.id)}
                        className="inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg bg-muted/60 px-2 text-xs font-medium transition-colors hover:bg-muted aria-pressed:bg-primary/15 aria-pressed:text-primary focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="size-2 shrink-0 rounded-full" aria-hidden style={{backgroundColor:c.color}}/>
                        <span className="truncate">{c.label}</span>
                      </button>
                    ))}
                  </div>
                )}
                {autoSuggested ? (
                  <p className="text-xs text-primary">{t("tx.dialog.autoSuggested")}</p>
                ) : null}
                {limitNote ? <LimitHint currency={form.refs.currency} note={limitNote} /> : null}
                <SplitPartsEditor
                  amount={amount}
                  splitParts={splitParts}
                  setSplitParts={setSplitParts}
                  categories={filteredCategories}
                />
              </div>

              {type === "EXPENSE" && categoryId && !splitParts.length ? (
                <PaymentLink key={categoryId} categoryId={categoryId} restored={Boolean(restored)} />
              ) : null}
              {/* Account — «+ Новый» opens NewAccountDialog over this one. */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="fab-account">
                    {type === "TRANSFER" ? t("tx.transfer.from") : t("common.account")}
                  </Label>
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    onClick={() => setShowNewAccount(true)}
                  >
                    {t("tx.dialog.newAccount")}
                  </button>
                </div>
                <Select value={accountId || undefined} onValueChange={keepChoice(setAccountId)}>
                  <SelectTrigger id="fab-account">
                    <SelectValue placeholder={t("ai.selectAccount")} />
                  </SelectTrigger>
                  <SelectContent>
                    {activeAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name} · {a.currency}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {betterCard ? <CashbackHint card={betterCard} onSwitch={setAccountId} /> : null}
              </div>

              {tripHere ? (
                <TripHint trip={tripHere} skipTrip={skipTrip} onSkipTripChange={setSkipTrip} />
              ) : null}

              {type === "TRANSFER" ? (
                <TransferToAccountField
                  accounts={activeAccounts}
                  fromAccountId={accountId}
                  toAccountId={toAccountId}
                  onChange={setToAccountId}
                />
              ) : null}

              <ExchangeField form={form} />
              <div className="space-y-2">
                <Label htmlFor="fab-date">{t("common.date")}</Label>
                {/* Дата — десять знаков; на всю ширину диалога поле было
                    почти пустым. Рядом — три даты, нужные почти всегда: вчерашнюю
                    трату через календарь телефона записывали пятью касаниями. */}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="fab-date"
                    name="date"
                    type="date"
                    className="w-full sm:w-44"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    required
                  />
                  {quickDates().map((quick) => (
                    <Button
                      key={quick.id}
                      type="button"
                      size="sm"
                      variant={date === quick.iso ? "secondary" : "outline"}
                      className="h-auto min-h-10 flex-auto px-1.5 text-[13px] sm:flex-none sm:px-3 sm:text-sm"
                      aria-pressed={date === quick.iso}
                      data-testid={`qa-date-${quick.id}`}
                      onClick={() => setDate(quick.iso)}
                    >
                      {t(`qa.date.${quick.id}`)}
                    </Button>
                  ))}
                </div>
              </div>

              {type === "EXPENSE" ? <FamilyFields isNew /> : null}

              <button type="button" className="flex min-h-10 items-center justify-between rounded-md bg-muted/50 px-3 text-sm sm:hidden"
                aria-expanded={more} onClick={() => setMore(!more)}>
                {t("ux.details")} <span aria-hidden>{more ? "−" : "+"}</span>
              </button>
              <div className={cn("min-w-0 gap-3 sm:grid", more ? "grid" : "hidden")}>
              <div className="space-y-2">
                <Label htmlFor="fab-description">{t("qa.descLabel")}</Label>
                <Input
                  id="fab-description"
                  name="description"
                  maxLength={180}
                  placeholder={t("qa.descPlaceholder")}
                  value={description}
                  onChange={(event) => onDescriptionChange(event.target.value)}
                />
                {/* Набранное и сохранённое расходятся — см. CleanedDescriptionNote. */}
                {cleanedDescription !== null ? (
                  <CleanedDescriptionNote text={cleanedDescription} />
                ) : null}
              </div>

              {type !== "TRANSFER" ? (
                <div className="space-y-2">
                  <FieldLabel htmlFor="fab-tags" help={t("help.tx.tags")}>
                    {t("tx.dialog.tags")}
                  </FieldLabel>
                  <Input
                    id="fab-tags"
                    name="tags"
                    placeholder={t("tx.dialog.tagsPlaceholder")}
                    value={tags}
                    onChange={(event) => setTags(event.target.value)}
                  />
                </div>
              ) : null}

              </div>

              {!amountsHidden && suggestion?.source && (
                <details className="min-w-0 text-sm">
                  <summary className="cursor-pointer py-3 text-primary">{t("bank.source")}</summary>
                  <p className="rounded-lg bg-muted p-2 [overflow-wrap:anywhere]">{suggestion.source()}</p>
                </details>
              )}
              {suggestion?.review && (
                <label className="flex min-h-11 items-center gap-3 rounded-xl border bg-muted/40 p-3 text-sm">
                  <input type="checkbox" required className="size-5 shrink-0 accent-primary"
                    key={JSON.stringify([type, amount, date, categoryId, accountId, toAccountId, sourceCurrency,
                      form.entryCurrency, form.rateOverride, splitParts])} />
                  {t("bank.confirm")}
                </label>
              )}
            </form>
          </div>
          {!suggestion && cameraPossible() ? (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => void scanReceipt()}
            >
              <ScanLine className="size-4" />
              {t("qa.receipt.scan")}
            </Button>
          ) : null}
          {type !== "TRANSFER" && !review && !suggestion ? (
            <FavoriteChips
              key={type}
              currency={sourceCurrency}
              type={type}
              accountId={accountId}
              onRecorded={async () => {
                await markRecorded();
                setOpen(false);
                router.refresh();
              }}
            />
          ) : null}
          </div>
              <DialogFooter className="grid grid-cols-2 gap-2 sm:flex">
                <Button type="button" variant="outline" disabled={busy || closing} onClick={leaveEntry}>
                  {t(suggestion ? "bank.back" : failed ? "qa.draft.retry" : "tx.dialog.cancel")}
                </Button>
                <Button type="submit" form="quick-entry" disabled={busy || blocked} className="min-h-11 bg-primary text-primary-foreground hover:bg-primary/90">{busy ? t("ux.saving") : t("common.add")}</Button>
              </DialogFooter>
        </DialogContent>
      </Dialog>

      <NewAccountDialog
        open={showNewAccount}
        onOpenChange={setShowNewAccount}
        onCreated={async (id) => {
          await reloadRefs();
          setAccountId(id);
        }}
      />
      <ReceiptPhotoDialog transactionId={photoFor} onClose={() => setPhotoFor(null)} />
      <NewCategoryDialog
        open={showNewCategory}
        onOpenChange={setShowNewCategory}
        kind={type === "INCOME" ? "INCOME" : "EXPENSE"}
        onCreated={async (id) => {
          await reloadRefs();
          setCategoryId(id);
          setManualCategory(true);
          setAutoSuggested(false);
        }}
      />
    </>
  );
}
