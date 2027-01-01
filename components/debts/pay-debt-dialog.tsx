"use client";

// «Внести платёж» по долгу. Раньше платёж записывался только автоплатежом на
// заранее заданную сумму, а внести лишнюю тысячу или заплатить в другой день
// значило править остаток долга руками и отдельно записывать расход. Здесь одно
// окно: сумма, счёт, дата — и расход записан, а долг стал меньше.

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { keepChoice } from "@/components/transactions/quick-create";
import { AmountInput } from "@/components/ui/amount-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { useConfirmFutureDate } from "@/hooks/use-confirm-future-date";
import { convert, type CurrencyRates } from "@/lib/currency";
import { monthKey, paymentAmount } from "@/lib/debts/auto-pay";
import { roundMoney, isUsableMoney } from "@/lib/utils";
import { apiClient } from "@/lib/api/client";
import type { LiabilitiesPageData } from "@/lib/data";
import { paymentCurrency, formatInputDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";

type Debt = LiabilitiesPageData["liabilities"][number];

export function PayDebtDialog({
  debt,
  onClose,
  onDone
}: {
  debt: Debt | null;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  return (
    <Dialog open={debt !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {debt ? <PayForm key={debt.id} debt={debt} onClose={onClose} onDone={onDone} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PayForm({
  debt,
  onClose,
  onDone
}: {
  debt: Debt;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const confirmFutureDate = useConfirmFutureDate();
  const paid = debt.lastPaidMonth === monthKey(new Date());
  const scheduled = paid ? 0 : paymentAmount(debt, true);
  const [amount, setAmount] = useState(scheduled > 0 ? String(scheduled) : "");
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; currency: string }>>(
    []
  );
  const [rates, setRates] = useState<CurrencyRates>();
  const [loading, setLoading] = useState(true);
  const [accountId, setAccountId] = useState(debt.paymentAccountId ?? "");
  const [date, setDate] = useState(formatInputDate(new Date()));
  const [busy, setBusy] = useState(false);

  const account = accounts.find((item) => item.id === accountId);
  const entered = roundMoney(Number(amount.replace(/\s/g, "").replace(",", ".")));
  const spent = account ? roundMoney(convert(entered, debt.currency, account.currency, rates)) : 0;
  const valid = isUsableMoney(entered) && isUsableMoney(spent);

  useEffect(() => {
    let alive = true;
    void apiClient
      .get("/import")
      .then((result) => {
        if (!alive) return;
        // Счета и курсы получаем из одного снимка книги.
        const usable = result?.accounts ?? [];
        setRates(result.currencyRates);
        setAccounts(usable);
        setAccountId((was) =>
          usable.some((account) => account.id === was) ? was : (usable[0]?.id ?? "")
        );
      })
      .catch(() => { if (alive) setFailed(true); })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  async function submit() {
    if (busy || !account || !valid) return;
    setBusy(true);
    try {
      if (!(await confirmFutureDate(date))) return;
      const result = await apiClient.post("/debts/pay", {
        id: debt.id,
        amount,
        accountId,
        date,
        expectedUpdatedAt: debt.updatedAt ?? "",
        expectedBalance: debt.balance,
        expectedCurrency: account.currency,
        expectedSpent: spent
      });
      toast.success(
        result.closed
          ? t("debt.pay.closed")
          : t("debt.pay.done", {
              amount: paymentCurrency(result.paid, debt.currency),
              balance: paymentCurrency(result.balance, debt.currency)
            })
      );
      await onDone();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("debt.toast.saveError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      data-testid="pay-debt"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("debt.pay.title", { name: debt.name })}</DialogTitle>
        <DialogDescription>
          {t(paid ? "debt.pay.already" : scheduled ? "debt.pay.lead" : "debt.pay.manual", {
            balance: paymentCurrency(debt.balance, debt.currency),
            payment: paymentCurrency(scheduled, debt.currency)
          })}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2">
        <Label htmlFor="pay-amount">
          {t("debt.pay.amount")} · {debt.currency}
        </Label>
        <AmountInput
          id="pay-amount"
          autoFocus
          required
          placeholder="0.00"
          value={amount}
          onValueChange={setAmount}
        />
        <div className="flex flex-wrap gap-2">
          {scheduled > 0 && scheduled < debt.balance ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAmount(String(scheduled))}
            >
              {t("debt.pay.scheduled")}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setAmount(String(debt.balance))}
          >
            {t("debt.pay.all")}
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <Label>{t("debt.pay.account")}</Label>
        {/* Radix сообщает пустое значение, когда список счетов подгрузился и
            прежнего значения в нём нет, — это не выбор человека (см. keepChoice). */}
        <Select value={accountId} onValueChange={keepChoice(setAccountId)}>
          <SelectTrigger aria-label={t("debt.pay.account")}>
            <SelectValue placeholder={t("ai.selectAccount")} />
          </SelectTrigger>
          <SelectContent>
            {accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {account.name} · {account.currency}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {failed && <div role="alert" className="space-y-2 text-sm"><p>{locale === "en" ? "Could not load accounts." : "Не удалось загрузить счета."}</p>
          <Button type="button" variant="outline" onClick={() => {setLoading(true); setFailed(false); retry(n => n + 1);}}>{locale === "en" ? "Retry" : "Повторить"}</Button></div>}
        {!failed && !loading && !accounts.length && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("debt.pay.noAccount")}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="pay-date">{t("common.date")}</Label>
        <Input
          id="pay-date"
          type="date"
          className="w-full min-w-0"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          required
        />
      </div>

      {valid && account && (
        <dl aria-live="polite" className="grid gap-2 rounded-xl bg-muted/60 p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-x-2">
            <dt>{t("fx.debit")}</dt>
            <dd className="font-semibold tabular-nums">
              {paymentCurrency(spent, account.currency)}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-2">
            <dt>{t("debt.pay.after")}</dt>
            <dd className="font-semibold tabular-nums">
              {paymentCurrency(Math.max(0, roundMoney(debt.balance - entered)), debt.currency)}
            </dd>
          </div>
        </dl>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("tx.dialog.cancel")}
        </Button>
        <Button type="submit" disabled={busy || !account || !valid}>
          {t("debt.pay.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}
