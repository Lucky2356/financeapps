"use client";

import { useState } from "react";

import { removeMine, writeMine } from "@/lib/storage/mine";
import { flushExtras } from "@/lib/storage/private-extras";
import { DRAFT_KEY, encodeDraft, hasContent } from "@/lib/transactions/quick-draft";

import { lastOfType } from "@/components/quick-add-fab/helpers";
import type { QuickAddForm } from "@/components/quick-add-fab/use-quick-add-form";

/** Черновик: недописанное откладывается при закрытии и возвращается при открытии. */
export function useQuickAddDraft(form: QuickAddForm) {
  const { type, amount, categoryId, accountId, description, tags, date, ledger } = form;
  const [closing, setClosing] = useState(false);

  /** Окно закрывается записью: черновик стирается, а не откладывается. */
  function markRecorded() {
    removeMine(DRAFT_KEY);
    return flushExtras();
  }

  // После исчезновения диалога страница может сразу выгрузиться.
  // Ждём окончания шифрования и записи, пока форма ещё на экране.
  async function closeWithDraft() {
    if (closing) return;
    setClosing(true);
    const draft = {
      v: 1 as const,
      savedAt: Date.now(),
      type,
      amount,
      entryCurrency: form.entryCurrency,
      pair: form.rateOverride?.pair,
      rate: form.rateOverride?.value,
      categoryId,
      accountId,
      description,
      tags,
      date
    };
    try {
      if (hasContent(draft)) writeMine(DRAFT_KEY, encodeDraft(draft));
      else removeMine(DRAFT_KEY);
      await flushExtras();
    } finally {
      form.setOpen(false);
      setClosing(false);
    }
  }

  /** «Начать заново»: убрать восстановленное и вернуться к пустой форме. */
  function startOver() {
    form.setAmount("");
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
    removeMine(DRAFT_KEY);
  }

  return { markRecorded, startOver, closing, closeWithDraft };
}
