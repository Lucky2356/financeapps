"use client";

// Напоминания и виджет на телефоне (Android).
//
// Расписание на месяц вперёд собирается при запуске, после каждой правки
// (с задержкой — правки идут пачками) и при возвращении в приложение, и
// целиком заменяет прежнее (lib/reminders/plan.ts → InstallerPlugin.kt). Туда
// же — «Можно тратить сегодня» для виджета. Вне Android ничего не делает:
// на компьютере срочное показывает AutomationRunner.

import { toast } from "sonner";
import { useEffect } from "react";

import { apiClient } from "@/lib/api/client";
import { onDataChanged } from "@/lib/api/data-events";
import { formatCurrency } from "@/lib/format";
import { translate } from "@/lib/i18n/catalog";
import { getClientLocale } from "@/lib/i18n/client-locale";
import {
  askNotifications,
  cancelReminders,
  scheduleReminders,
  updateWidget
} from "@/lib/platform/android-notify";
import { isAndroidShell } from "@/lib/platform/device";
import {
  currentPhoneUpdate, nextPhoneUpdate, protectPhone, resumePhoneUpdates, writePhoneUpdate
} from "@/lib/platform/phone-privacy";
import { areAmountsHidden, PREFERENCES_CHANGED } from "@/lib/preferences";
import { planReminders } from "@/lib/reminders/plan";
import { readMine, writeMine } from "@/lib/storage/mine";

export const EVENING_REMINDER_KEY = "reminder-evening";
const ONCE_KEY = "reminders-once";

/** Вечернее напоминание включено, пока человек его не выключил. */
export function eveningReminderOn(): boolean {
  return readMine(EVENING_REMINDER_KEY) !== "0";
}

let warned = false;

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
};

export async function refreshPhoneReminders(): Promise<void> {
  if (!isAndroidShell()) return;
  const locale = getClientLocale();
  const t = (key: string, values?: Record<string, string | number>) =>
    translate(locale, key, values);
  const day = today();
  const ticket = nextPhoneUpdate();
  if (ticket === null) return;
  const settings = await apiClient.get("/settings").catch(() => null);
  const payments = Boolean(settings?.paymentReminders);
  const evening = eveningReminderOn();
  const [forecast, budgets, accounts, todays, allowance] = await Promise.all([
    payments ? apiClient.get("/forecast").catch(() => null) : null,
    payments ? apiClient.get("/budgets").catch(() => null) : null,
    payments ? apiClient.get("/accounts").catch(() => null) : null,
    evening && settings ? apiClient.get(`/transactions?from=${day}&to=${day}&limit=10`).catch(() => null) : null,
    apiClient.get("/allowance").catch(() => null)
  ]);
  if (!currentPhoneUpdate(ticket)) return;
  const masked = areAmountsHidden();
  if (!allowance || masked) await writePhoneUpdate(ticket, () => updateWidget("••••", ""));
  const currency = forecast?.currency ?? budgets?.currency ?? settings?.currency ?? "RUB";
  const money = (value: number) => formatCurrency(value, currency);

  // Виджет — всегда: он на рабочем столе, только если человек его поставил.
  if (allowance && !masked) {
    await writePhoneUpdate(ticket, () => updateWidget(
      money(Math.max(allowance.leftToday, 0)),
      t("widget.note", {
        date: new Date().toLocaleDateString(locale === "en" ? "en-GB" : "ru-RU", {
          day: "numeric",
          month: "short"
        })
      })
    ));
  }

  if (!settings || !currentPhoneUpdate(ticket) || (payments && (!forecast || !budgets || !accounts)) || (evening && !todays)) return;
  if (!payments && !evening) {
    await writePhoneUpdate(ticket, cancelReminders);
    return;
  }

  let once: Record<string, number> = {};
  try {
    once = JSON.parse(readMine(ONCE_KEY) ?? "{}") as Record<string, number>;
  } catch {
    once = {};
  }
  const items = planReminders({
    now: new Date(),
    daysAhead: 30,
    payments: payments
      ? (forecast?.reminderEvents ?? forecast?.upcomingEvents ?? [])
          .filter((event) => event.type === "EXPENSE")
          .map((event) => ({
            id: event.id,
            date: event.date,
            title: event.title,
            amount: event.amount
          }))
      : [],
    budgets: payments
      ? (budgets?.budgets ?? []).map((row) => ({
          categoryId: row.categoryId,
          category: row.category,
          spent: row.spent,
          limit: row.limitAmount
        }))
      : [],
    deposits: payments
      ? (accounts?.accounts ?? []).flatMap((account) =>
          account.depositEndsOn && account.balance > 0
            ? [{ id: account.id, name: account.name, endsOn: account.depositEndsOn }]
            : []
        )
      : [],
    evening,
    loggedToday: (todays?.pagination.total ?? 0) > 0,
    weekly: payments,
    once,
    money,
    t
  });
  if (items.length === 0) {
    await writePhoneUpdate(ticket, cancelReminders);
    return;
  }
  const neutral = areAmountsHidden() || readMine("reminder-details") !== "1";
  const safe = neutral ? items.map(item => ({
    ...item, title: locale === "en" ? "Financial Assistant" : "Финансовый помощник",
    body: locale === "en" ? "Open the app to review reminders" : "Откройте приложение, чтобы проверить напоминания"
  })) : items;
  const granted = await askNotifications();
  if (!currentPhoneUpdate(ticket)) return;
  const scheduled = granted && await writePhoneUpdate(ticket, () => scheduleReminders(safe));
  if (!currentPhoneUpdate(ticket)) return;
  if (!scheduled) {
    await writePhoneUpdate(ticket, cancelReminders);
    if (!currentPhoneUpdate(ticket)) return;
    if (!warned) toast.warning(locale === "en" ? "Reminders unavailable. Check notification settings." : "Напоминания недоступны. Проверьте разрешение и канал уведомлений.");
    warned = true;
    return;
  }
  warned = false;

  // «Один раз» — запомнить, когда назначено; прошлые месяцы забыть.
  const month = day.slice(0, 7);
  const next: Record<string, number> = {};
  for (const [key, at] of Object.entries(once)) if (key.includes(month) || (key.startsWith("pay:") && key.slice(-10) >= day)) next[key] = at;
  for (const item of items) if (item.key.startsWith("limit:") || item.key.startsWith("pay:")) next[item.key] = item.at;
  writeMine(ONCE_KEY, JSON.stringify(next));
}

export function PhoneReminders() {
  useEffect(() => {
    if (!isAndroidShell()) return;
    resumePhoneUpdates();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = (delay: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refreshPhoneReminders().catch(() => undefined), delay);
    };
    soon(1500);
    const stop = onDataChanged(() => soon(3000));
    let hidden = areAmountsHidden();
    const privacyChanged = () => {
      if (hidden === areAmountsHidden()) return;
      hidden = areAmountsHidden();
      // The launcher keeps the previous text even after the app is closed.
      // Mask it immediately, even if a fresh balance cannot be read.
      if (hidden) void protectPhone("privacy");
      soon(0);
    };
    window.addEventListener(PREFERENCES_CHANGED, privacyChanged);
    const back = () => {
      if (document.visibilityState === "visible") soon(1000);
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      void protectPhone("lock");
      stop();
      window.removeEventListener(PREFERENCES_CHANGED, privacyChanged);
      document.removeEventListener("visibilitychange", back);
      if (timer) clearTimeout(timer);
    };
  }, []);
  return null;
}
