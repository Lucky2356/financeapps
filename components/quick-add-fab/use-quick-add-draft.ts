"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n/context";
import { readMine, removeMine, writeMine } from "@/lib/storage/mine";
import { flushExtras } from "@/lib/storage/private-extras";
import { DRAFT_KEY, encodeDraft, hasContent } from "@/lib/transactions/quick-draft";

import { lastOfType } from "@/components/quick-add-fab/helpers";
import type { QuickAddForm } from "@/components/quick-add-fab/use-quick-add-form";

/** Черновик: недописанное откладывается при закрытии и возвращается при открытии. */
export function useQuickAddDraft(form: QuickAddForm, preserveDraft: boolean) {
  const { t } = useI18n();
  const { type, amount, categoryId, accountId, description, tags, date, ledger } = form;
  const [closing, setClosing] = useState(false);
  const [failed, setFailed] = useState(false);

  /** Окно закрывается записью: черновик стирается, а не откладывается. */
  async function markRecorded() {
    setFailed(false);
    if (preserveDraft || !readMine(DRAFT_KEY)) return;
    removeMine(DRAFT_KEY);
    try {
      await flushExtras();
    } catch {
      // The transaction has already committed. Never offer to submit it again.
      toast.warning(t("qa.draft.cleanup"));
    }
  }

  // После исчезновения диалога страница может сразу выгрузиться.
  // Ждём окончания шифрования и записи, пока форма ещё на экране.
  async function closeWithDraft() {
    if (closing) return;
    if (preserveDraft) {
      form.setOpen(false);
      return;
    }
    const previous = readMine(DRAFT_KEY);
    setClosing(true);
    const entered = {
      amount, description, tags,
      pair: form.rateOverride?.pair,
      rate: form.rateOverride?.value
    };
    const draft = {
      v: 1 as const,
      savedAt: Date.now(),
      type,
      ...entered,
      entryCurrency: form.entryCurrency,
      categoryId,
      accountId,
      accountCurrency: form.activeAccounts.find(a => a.id === accountId)?.currency,
      toAccountCurrency: type === "TRANSFER"
        ? form.activeAccounts.find(a => a.id === form.toAccountId)?.currency : undefined,
      reviewCurrency: form.reviewCurrency ?? undefined,
      toAccountId: type === "TRANSFER" && (form.activeAccounts.length > 2 || hasContent(entered))
        ? form.toAccountId : undefined,
      splitParts: form.splitParts.length ? form.splitParts : undefined,
      date
    };
    try {
      if (hasContent(draft)) writeMine(DRAFT_KEY, encodeDraft(draft));
      else if (previous) removeMine(DRAFT_KEY);
      if (hasContent(draft) || previous) await flushExtras();
      setFailed(false);
      form.setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      setClosing(false);
    }
  }

  /** «Начать заново»: убрать восстановленное и вернуться к пустой форме. */
  async function startOver() {
    if (closing) return;
    setClosing(true);
    try {
      removeMine(DRAFT_KEY);
      await flushExtras();
      setFailed(false);
    } catch {
      toast.error(t("qa.draft.removeFailed"));
      return;
    } finally {
      setClosing(false);
    }
    form.setAmount("");
    form.setToAccountId("");
    form.setEntryCurrency("");
    form.setRateOverride(null);
    form.setDescription("");
    form.setTags("");
    form.setSplitParts([]);
    form.setCleanedDescription(null);
    form.setManualCategory(false);
    form.setAutoSuggested(false);
    form.setCategoryId(lastOfType(ledger, type)?.category.id ?? "");
    form.setRestored(false);
    form.setReviewCurrency(null);
  }

  function discardChanges() {
    setFailed(false);
    form.setOpen(false);
  }
  return { markRecorded, startOver, closing, closeWithDraft, failed, discardChanges };
}
