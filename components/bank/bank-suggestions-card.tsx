"use client";

// «Из уведомлений банка»: заплатили — трата ждёт здесь, записать одним
// нажатием. Категорию подбирают правила и прошлые операции; не нашлась —
// откроется окно быстрого добавления с уже вписанной суммой и местом.
// То, что уже записано руками (та же сумма в тот же день), не предлагается.

import { BellRing, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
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
import { requestQuickAdd } from "@/lib/transactions/quick-add-request";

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

  const load = useCallback(async () => {
    const stored = parseStored(readMine(BANK_SUGGESTIONS_KEY));
    setItems(stored);
    if (stored.length === 0) return;
    const since = formatInputDate(new Date(Date.now() - 16 * 86_400_000));
    const [recent, references] = await Promise.all([
      apiClient.get(`/transactions?from=${since}&limit=all`).catch(() => null),
      apiClient.get("/import").catch(() => null)
    ]);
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
    setItems(next);
  }

  const pending = pendingSuggestions(
    items.map(item => {
      if (item.id.startsWith(LOLI_PREFIX)) return item;
      const similar = similarNotice(item, items);
      const uncertain = !verifiedAccount(item, refs?.accounts ?? []);
      return similar || uncertain || hidden ? { ...item, review: true } : item;
    }),
    (ledger?.transactions ?? []).map((row) => ({
      id: row.id,
      amount: row.amount,
      accountId: row.account.id,
      accountName: row.account.label,
      currency: row.accountCurrency ?? ledger?.currency ?? currency,
      date: row.date,
      type: row.type
    })),
    new Set(parseHandled(readMine(BANK_RECORDED_KEY))),
    (item) => item.id.startsWith(LOLI_PREFIX) ? target(item).accountId : verifiedAccount(item, refs?.accounts ?? [])
  );
  if (pending.length === 0) return null;

  const money = (value: number) => paymentCurrency(value, "RUB");
  const when = (item: BankSuggestion) =>
    new Date(item.at).toLocaleString(locale === "en" ? "en-GB" : "ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    });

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
      history: (ledger?.transactions ?? []).map((row) => ({
        description: row.description,
        type: row.type === "INCOME" ? "INCOME" : "EXPENSE",
        category: { id: row.category.id }
      })),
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
        review: Boolean(item.review),
        recorded: (...ids) => complete(item.id, ...ids)
      },
      type: item.type,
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
    if (item.review || !accountId || !categoryId) return edit(item);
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
          onClick: () =>
            void apiClient
              .delete(`/transactions?id=${encodeURIComponent(created.id)}`)
              .then(() => toast.success(t("fav.undone")))
              .catch(() => undefined)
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
        <ul className="divide-y rounded-lg border">
          {pending.slice(0, SHOWN).map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2"
              data-testid="bank-suggestion"
            >
              <div className="min-w-0 flex-1 basis-36">
                <p className="truncate font-medium">
                  {item.merchant || (item.type === "INCOME" ? t("bank.income") : t("bank.expense"))}
                </p>
                <p className="truncate text-xs text-muted-foreground">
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
                  {!hidden && typeof item.source === "string" && item.source && (
                    <NotificationSource source={item.source} />
                  )}
                </div>
              )}
              <div className="flex max-w-full flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  className="min-h-11"
                  disabled={busy !== null}
                  onClick={() => void record(item)}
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
                  aria-label={t("bank.edit")}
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
                  aria-label={t("bank.dismiss")}
                  onClick={() => {
                    forget(item.id);
                    void flushExtras().catch(() => toast.warning(t("bank.dismissFailed")));
                  }}
                  data-testid="bank-dismiss"
                >
                  <X className="size-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {pending.length > SHOWN ? (
          <p className="text-xs text-muted-foreground">
            {t("bank.more", { count: pending.length - SHOWN })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
