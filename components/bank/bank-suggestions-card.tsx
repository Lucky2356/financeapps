"use client";

// «Из уведомлений банка»: заплатили — трата ждёт здесь, записать одним
// нажатием. Категорию подбирают правила и прошлые операции; не нашлась —
// откроется окно быстрого добавления с уже вписанной суммой и местом.
// То, что уже записано руками (та же сумма в тот же день), не предлагается.

import { BellRing, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useAmountsHidden } from "@/components/amounts-toggle";
import { deviceMember } from "@/components/family/family-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiClient } from "@/lib/api/client";
import { onDataChanged } from "@/lib/api/data-events";
import type { BankSuggestion } from "@/lib/bank/notification-parse";
import {
  addHandled,
  BANK_EVENT,
  BANK_HANDLED_KEY,
  BANK_RECORDED_KEY,
  BANK_SUGGESTIONS_KEY,
  parseHandled,
  parseStored,
  pendingSuggestions,
  resolveTarget,
  verifiedAccount,
  similarNotice
} from "@/lib/bank/suggestions";
import type { ImportPageData, TransactionsPageData } from "@/lib/data";
import { LOLI_LINKS_KEY, LOLI_PREFIX, parseLinks, withLink } from "@/lib/loli/inbox";
import { paymentCurrency, formatInputDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { LAST_ACCOUNT_KEY, readMine, writeMine } from "@/lib/storage/mine";
import { flushExtras } from "@/lib/storage/private-extras";
import { createCategorySuggester } from "@/lib/category-suggest";
import { transferKeyOf } from "@/lib/transactions/transfers";
import { requestQuickAdd, type BankEdit } from "@/lib/transactions/quick-add-request";

const SHOWN = 5;

function NotificationSource({ source }: { source: string }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  return (
    <div className="min-w-0">
      <Button type="button" variant="link" size="sm" className="min-h-11 px-0 text-left"
        aria-expanded={shown} onClick={() => setShown(!shown)}>
        {t(shown ? "bank.hideSource" : "bank.source")}
      </Button>
      {shown && <p className="rounded-lg bg-muted p-2 text-sm [overflow-wrap:anywhere]">{source}</p>}
    </div>
  );
}

export function BankSuggestionsCard({ currency }: { currency: string }) {
  const { t, locale } = useI18n();
  const hidden = useAmountsHidden();
  const router = useRouter();
  const [items, setItems] = useState<BankSuggestion[]>([]);
  const [ledger, setLedger] = useState<TransactionsPageData | null>(null);
  const [refs, setRefs] = useState<ImportPageData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [shown, setShown] = useState(SHOWN);
  const [drafts, setDrafts] = useState<Record<string, BankEdit>>({});
  const [debtCategories, setDebtCategories] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const current = ++ticket.current;
    const stored = parseStored(readMine(BANK_SUGGESTIONS_KEY))
      .filter(item => item.id.startsWith(LOLI_PREFIX) || item.at >= Date.now() - 14 * 86400000);
    setItems(stored);
    if (stored.length === 0) return;
    const since = formatInputDate(new Date(Date.now() - 16 * 86_400_000));
    const [recent, references, debts] = await Promise.all([
      apiClient.get(`/transactions?from=${since}&limit=all`).catch(() => null),
      apiClient.get("/import").catch(() => null),
      apiClient.get("/debts").catch(() => null)
    ]);
    if (current !== ticket.current) return;
    setLoadError(!recent || !references || !debts);
    setDebtCategories(debts ? (debts.liabilities ?? []).flatMap(row =>
      !row.settledAt && row.balance > 0 && row.paymentCategoryId ? [row.paymentCategoryId] : []) : null);
    setLedger(recent);
    setRefs(references);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
    const onChange = () => void load();
    window.addEventListener(BANK_EVENT, onChange);
    // Записали ту же трату руками или с другого устройства — предложение уходит.
    const stop = onDataChanged(onChange);
    return () => {
      window.removeEventListener(BANK_EVENT, onChange);
      stop();
    };
  }, [load]);

  function forget(id: string) {
    const next = parseStored(readMine(BANK_SUGGESTIONS_KEY)).filter((item) => item.id !== id);
    writeMine(BANK_SUGGESTIONS_KEY, JSON.stringify(next));
    writeMine(
      BANK_HANDLED_KEY,
      JSON.stringify(addHandled(parseHandled(readMine(BANK_HANDLED_KEY)), id))
    );
    const fingerprint = items.find(row => row.id === id)?.fingerprint;
    if (fingerprint) writeMine(BANK_HANDLED_KEY, JSON.stringify(
      addHandled(addHandled(parseHandled(readMine(BANK_HANDLED_KEY)), id), "seen:" + fingerprint)));
    setItems(next);
  }

  async function restore(item: BankSuggestion, recordedId?: string) {
    if (recordedId) {
      await apiClient.delete(`/transactions?id=${encodeURIComponent(recordedId)}`);
      writeMine(BANK_RECORDED_KEY, JSON.stringify(parseHandled(readMine(BANK_RECORDED_KEY)).filter(id => id !== recordedId)));
    }
    const current = parseStored(readMine(BANK_SUGGESTIONS_KEY));
    writeMine(BANK_HANDLED_KEY, JSON.stringify(parseHandled(readMine(BANK_HANDLED_KEY)).filter(id => id !== item.id)));
    if (!current.some(x => x.id === item.id)) writeMine(BANK_SUGGESTIONS_KEY,
      JSON.stringify([{ ...item, review: true }, ...current]));
    await flushExtras();
    window.dispatchEvent(new Event(BANK_EVENT));
    router.refresh();
  }

  const indexed = useMemo(() => {
    const history = (ledger?.transactions ?? []).map(row => ({
      description: row.description,
      type: row.type === "INCOME" ? "INCOME" as const : "EXPENSE" as const,
      category: { id: row.category.id }
    }));
    return { history, suggester: createCategorySuggester(history) };
  }, [ledger]);
  const pending = pendingSuggestions(
    items.map(item => {
      if (item.id.startsWith(LOLI_PREFIX)) return item;
      const similar = similarNotice(item, items);
      const uncertain = !verifiedAccount(item, refs?.accounts ?? []);
      return similar || uncertain || hidden || loadError || !!drafts[item.id] || !ledger
        ? { ...item, review: true } : item;
    }),
    (ledger?.transactions ?? []).map((row) => ({
      id: row.id,
      amount: row.amount,
      accountId: row.account.id,
      accountName: row.account.label,
      transfer: Boolean(transferKeyOf(row)),
      description: row.description ?? null,
      currency: row.accountCurrency ?? ledger?.currency ?? currency,
      date: row.date,
      type: row.type
    })),
    new Set(parseHandled(readMine(BANK_RECORDED_KEY))),
    (item) => item.id.startsWith(LOLI_PREFIX) ? target(item).accountId : verifiedAccount(item, refs?.accounts ?? [])
  );
  if (pending.length === 0) return null;

  const money = (value: number) => paymentCurrency(value, "RUB");
  const when = (item: BankSuggestion) => {
    const received = new Date(item.at);
    const language = locale === "en" ? "en-GB" : "ru-RU";
    const timestamp = received.toLocaleString(language, {
      day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
    });
    if (!item.date || item.date === formatInputDate(received)) return timestamp;
    const day = new Date(item.date + "T12:00:00").toLocaleDateString(language, {
      day: "numeric", month: "short", year: "numeric"
    });
    return locale === "en" ? day + " · Received " + timestamp : day + " · Получено " + timestamp;
  };

  function target(item: BankSuggestion) {
    const resolved = resolveTarget(item, {
      accounts: (refs?.accounts ?? []) as Array<{
        id: string;
        name: string;
        isArchived?: boolean;
        currency?: string;
      }>,
      categories: refs?.categories ?? [],
      rules: ledger?.rules ?? [],
      ...indexed,
      lastAccount: readMine(LAST_ACCOUNT_KEY)
    });
    if (!item.id.startsWith(LOLI_PREFIX)) resolved.accountId = verifiedAccount(item, refs?.accounts ?? []);
    return resolved;
  }

  function destination(item: BankSuggestion) {
    const { accountId, categoryId } = target(item);
    const account = refs?.accounts.find((a) => a.id === accountId);
    const category = refs?.categories.find((c) => c.id === categoryId);
    return [account?.name, category?.label].filter(Boolean).join(" · ");
  }

  function edit(item: BankSuggestion) {
    const { accountId, categoryId } = target(item);
    requestQuickAdd({
      suggestion: {
        source: item.source ? () => item.source : undefined,
        draft: drafts[item.id],
        keep: (draft) => setDrafts(all => ({ ...all, [item.id]: draft })),
        review: Boolean(item.review || drafts[item.id]),
        recorded: (...ids) => complete(item.id, ...ids)
      },
      type: item.possibleTransfer ? "TRANSFER" : item.type,
      prefill: {
        currency: "RUB",
        amount: item.amount,
        description: item.merchant,
        date: item.date,
        accountId,
        categoryId
      }
    });
  }

  async function complete(id: string, ...ids: string[]) {
    const [created] = ids;
    if (created) {
      writeMine(BANK_RECORDED_KEY, JSON.stringify(ids.reduce((all, key) => addHandled(all, key), parseHandled(readMine(BANK_RECORDED_KEY)))));
      if (id.startsWith(LOLI_PREFIX)) {
        const linked = withLink(parseLinks(readMine(LOLI_LINKS_KEY)), id.slice(LOLI_PREFIX.length), created);
        writeMine(LOLI_LINKS_KEY, JSON.stringify(linked));
      }
    }
    forget(id);
    await flushExtras();
    window.dispatchEvent(new Event(BANK_EVENT));
  }

  async function record(item: BankSuggestion) {
    const { accountId, categoryId } = target(item);
    if (item.review || !accountId || !categoryId || !debtCategories || !ledger ||
        debtCategories.includes(categoryId) || item.possibleTransfer || drafts[item.id]) return edit(item);
    setBusy(item.id);
    try {
      const created = await apiClient.post("/transactions", {
        type: item.type,
        accountId,
        categoryId,
        amount: String(item.amount),
        expectedCurrency: "RUB",
        date: item.date,
        description: item.merchant,
        ...deviceMember(item.type)
      });
      try {
        await complete(item.id, created.id);
        writeMine(LAST_ACCOUNT_KEY, accountId);
      } catch {
        toast.warning(t("bank.cleanup"));
      }
      const category = refs?.categories.find((entry) => entry.id === categoryId)?.label ?? "";
      toast.success(t("bank.recorded", { amount: money(item.amount), category }), {
        action: {
          label: t("fav.undo"),
          onClick: () => void restore(item, created.id)
            .then(() => toast.success(t("fav.undone")))
            .catch(() => toast.error(t("tx.toast.saveError")))
        }
      });
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("tx.toast.saveError"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card data-testid="bank-suggestions">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="size-4" />
          {t("bank.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {loadError && <p role="alert" className="mb-2 text-sm">
          {locale === "en" ? "Could not check the ledger and debts." : "Не удалось сверить журнал и долги."}
          <Button type="button" variant="link" onClick={() => void load()}>{locale === "en" ? "Retry" : "Повторить"}</Button>
        </p>}
        <ul className="divide-y rounded-lg border">
          {pending.slice(0, shown).map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2"
              data-testid="bank-suggestion"
            >
              <div className="min-w-0 flex-1 basis-36">
                <p className="font-medium [overflow-wrap:anywhere]">
                  {(!hidden && item.merchant) || (item.type === "INCOME" ? t("bank.income") : t("bank.expense"))}
                </p>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {when(item)} · {item.app}
                </p>
                <p className="break-words text-xs text-muted-foreground">{destination(item)}</p>
              </div>
              <span
                className={
                  item.type === "INCOME"
                    ? "max-w-full [overflow-wrap:anywhere] font-semibold tabular-nums text-success"
                    : "max-w-full [overflow-wrap:anywhere] font-semibold tabular-nums"
                }
              >
                {item.type === "INCOME" ? "+" : "−"}
                {money(item.amount)}
              </span>
              {item.review && (
                <div className="min-w-0 basis-full text-sm">
                  <p>{t(similarNotice(item, items) ? "bank.similar" :
                    !verifiedAccount(item, refs?.accounts ?? []) ? "bank.checkAccount" : "bank.reviewHint")}</p>
                  {item.possibleTransfer && <p>{locale === "en" ? "Check if this is a transfer between your accounts." : "Проверьте, не перевод ли это между своими счетами."}</p>}
                  {!hidden && item.alternateAmount != null && <p>
                    {locale === "en" ? "Other possible amount" : "Другой вариант суммы"} — {money(item.alternateAmount)}
                  </p>}
                </div>
              )}
              {!hidden && item.source && <div className="basis-full min-w-0"><NotificationSource source={item.source} /></div>}
              <div className="flex max-w-full flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  className="min-h-11"
                  disabled={busy !== null}
                  onClick={() => void record(item)}
                  aria-label={t(item.review ? "bank.review" : "bank.record") + " · " + item.app + " · " + when(item)}
                  data-testid="bank-record"
                >
                  {t(item.review ? "bank.review" : "bank.record")}
                </Button>
                {!item.review && <Button
                  type="button"
                  size="icon"
                  className="size-11"
                  disabled={busy !== null}
                  variant="ghost"
                  aria-label={t("bank.edit") + " · " + item.app + " · " + when(item)}
                  onClick={() => edit(item)}
                >
                  <Pencil className="size-4" />
                </Button>}
                <Button
                  type="button"
                  size="icon"
                  className="size-11"
                  disabled={busy !== null}
                  variant="ghost"
                  aria-label={t("bank.dismiss") + " · " + item.app + " · " + when(item)}
                  onClick={() => {
                    forget(item.id);
                    void flushExtras().then(() => toast(t("bank.dismiss"), {
                      action: { label: t("fav.undo"), onClick: () => void restore(item).catch(() => toast.error(t("tx.toast.saveError"))) }
                    })).catch(() => toast.warning(t("bank.dismissFailed")));
                  }}
                  data-testid="bank-dismiss"
                >
                  <X className="size-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {pending.length > shown && (
          <Button type="button" variant="outline" className="mt-2 min-h-11 w-full"
            onClick={() => setShown(n => n + SHOWN)}>
            {t("bank.more", { count: Math.min(SHOWN, pending.length - shown) })}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
