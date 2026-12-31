"use client";

import { ArrowRightLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { QuickAddForm } from "./use-quick-add-form";
import { quote, parseRate, exchange } from "@/lib/transactions/fx";
import { useI18n } from "@/lib/i18n/context";
import { isUsableMoney, toNumber } from "@/lib/utils";

export function ExchangeField({ form }: { form: QuickAddForm }) {
  const { t, locale } = useI18n();
  const { type, accountId, toAccountId, activeAccounts, entryCurrency, rateOverride } = form;
  const account = activeAccounts.find(a => a.id === accountId)?.currency;
  const target = activeAccounts.find(a => a.id === toAccountId)?.currency;
  const transfer = type === "TRANSFER";
  const from = transfer ? account : entryCurrency || account;
  const to = transfer ? target : account;
  if (!account || !from || !to || (transfer && accountId === toAccountId)) return null;
  const pair = JSON.stringify([type, accountId, toAccountId, from, to]);
  const { unit, counter, rate } = quote(from, to, form.refs.currencyRates);
  const value = rateOverride?.pair === pair ? rateOverride.value : String(rate);
  const changedPair = rateOverride?.value.trim() && rateOverride.pair !== pair;
  const parsed = parseRate(value);
  const result = exchange(toNumber(form.amount), from, to, parsed);
  const valid = isUsableMoney(parsed);
  return (
    <>
      <input type="hidden" name="expectedCurrency" value={account} />
      {transfer ? <input type="hidden" name="expectedTarget" value={to} />
        : <input type="hidden" name="entryCurrency" value={from} />}
      {changedPair && (
        <p role="alert" className="rounded-xl border p-3 text-sm">
          {form.restored
            ? t(from === to ? "qa.draft.noConversion" : "qa.draft.checkRate")
            : t(from === to ? "qa.rate.noConversion" : "qa.rate.checkRate")}
        </p>
      )}
      {from !== to && (
        <div className="space-y-1.5 rounded-xl bg-primary/5 p-3 text-sm">
          <label htmlFor="fab-rate" className="flex items-center gap-2 font-medium">
            <ArrowRightLeft className="size-4 text-primary" aria-hidden />{t("fx.rate")}
          </label>
          <div className="flex items-center gap-2">
            <span className="shrink-0">1 {unit} =</span>
            <Input required id="fab-rate" name="fxRate" inputMode="decimal" value={value}
              aria-invalid={!valid} className="min-w-0 flex-1 bg-background"
              onChange={event => form.setRateOverride({ pair, value: event.target.value })} />
            <span>{counter}</span>
          </div>
          <div aria-live="polite" className="num font-medium">
            {!valid ? t("fx.invalid") : isUsableMoney(result) ?
              <>{t(type === "EXPENSE" ? "fx.debit" : "fx.receive")} {result.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {to}</> : null}
          </div>
        </div>
      )}
      {form.reviewCurrency !== null && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            key={JSON.stringify([pair, form.amount, form.splitParts, value])}
            type="checkbox"
            required
            className="size-5 shrink-0"
          />
          {t(from === to ? "qa.draft.confirmAccount" : "qa.draft.confirmRate")}
        </label>
      )}
    </>
  );
}
