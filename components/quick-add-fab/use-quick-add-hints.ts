"use client";

import { useEffect, useState } from "react";

import { apiClient } from "@/lib/api/client";
import { convert } from "@/lib/currency";
import { exchange, parseRate, quote } from "@/lib/transactions/fx";
import { limitHint } from "@/lib/budget-limit-hint";
import { bestReward, rateFor, reward } from "@/lib/cashback/cashback";
import type { BudgetsPageData } from "@/lib/data";
import { formatInputDate } from "@/lib/format";

import { splitRemainder, toNumber } from "@/components/quick-add-fab/helpers";
import type { QuickAddForm } from "@/components/quick-add-fab/use-quick-add-form";

/** Подсказки под полями: выгоднее карта, идёт поездка, сколько осталось в лимите. */
export function useQuickAddHints(form: QuickAddForm) {
  const {
    open,
    type,
    date,
    categoryId,
    accountId,
    cashback,
    setCashback,
    trip,
    amount,
    splitParts
  } = form;
  const { activeAccounts } = form;
  // Лимиты месяца операции — для подсказки «осталось в лимите» под категорией.
  const [limits, setLimits] = useState<{
    month: string;
    rows: BudgetsPageData["budgets"];
  } | null>(null);

  // Какой картой выгоднее — по условиям кэшбэка месяца операции.
  const operationMonth = (date || formatInputDate(new Date())).slice(0, 7);
  useEffect(() => {
    if (!open || type !== "EXPENSE") return;
    let alive = true;
    void apiClient
      .get(`/cashback?month=${operationMonth}`)
      .then((result) => {
        if (!alive) return;
        const limits = result.summary.remainingLimits ?? {};
        setCashback(
          result.rules.map((rule) =>
            rule.limit === undefined ? rule : { ...rule, limit: limits[rule.id] ?? rule.limit }
          )
        );
      })
      .catch(() => {
        if (alive) setCashback([]);
      });
    return () => {
      alive = false;
    };
  }, [open, type, operationMonth, setCashback]);
  const operationDay = date || formatInputDate(new Date());
  const tripHere =
    type === "EXPENSE" && trip && trip.from <= operationDay && operationDay <= trip.to
      ? trip
      : null;

  // Лимиты читаются, пока окно открыто и это расход: за месяц операции — она
  // может быть и вчерашней, из прошлого месяца.
  useEffect(() => {
    if (!open || type !== "EXPENSE") return;
    let alive = true;
    void apiClient
      .get(`/budgets?month=${operationMonth}`)
      .then((result) => {
        if (alive) setLimits({ month: operationMonth, rows: result.budgets });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, type, operationMonth]);

  // Сколько осталось в лимите категории — до траты, с уже набранной суммой.
  const limitRow =
    limits?.month === operationMonth
      ? limits.rows.find((row) => row.categoryId === categoryId)
      : undefined;
  const entered =
    splitParts.length > 0 ? Math.max(splitRemainder(amount, splitParts), 0) : toNumber(amount);
  const base = form.refs.currency ?? "RUB";
  const account = activeAccounts.find((a) => a.id === accountId)?.currency ?? base;
  const from = form.entryCurrency || account;
  const pair = JSON.stringify([type, accountId, form.toAccountId, from, account]);
  const rate =
    form.rateOverride?.pair === pair
      ? parseRate(form.rateOverride.value)
      : quote(from, account, form.refs.currencyRates).rate;
  const charge = from === account ? entered : exchange(entered, from, account, rate);
  const inBase = from === base ? entered : convert(charge, account, base, form.refs.currencyRates);
  // Switching accounts must not change the currency of the typed amount.
  const eligible = cashback.filter((rule) =>
    activeAccounts.some((a) => a.id === rule.accountId && a.currency === account)
  );
  const best =
    type === "EXPENSE" && categoryId && !splitParts.length
      ? bestReward(eligible, categoryId, operationMonth, inBase, accountId)
      : null;
  const current = reward(rateFor(cashback, accountId, categoryId, operationMonth), inBase);
  const better =
    best && best.amount > current ? activeAccounts.find((a) => a.id === best.rule.accountId) : null;
  const betterCard =
    better && best
      ? { id: better.id, name: better.name, amount: best.amount, currency: base }
      : null;
  const limitNote =
    type === "EXPENSE" && categoryId
      ? limitHint(limitRow, Number.isFinite(inBase) ? inBase : 0)
      : null;

  return { betterCard, tripHere, limitNote };
}
