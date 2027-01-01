"use client";

// Забрать накопленные уведомления банка у телефона и превратить в предложения.
//
// При запуске и каждый раз, когда приложение снова на экране: заплатили в
// магазине, открыли приложение — трата уже ждёт на главной. Включается в
// настройках («Траты из уведомлений банка»); выключено — остановить сбор.

import { toast } from "sonner";
import { getClientLocale } from "@/lib/i18n/client-locale";
import { useEffect } from "react";

import { parseBankNotification, type BankSuggestion } from "@/lib/bank/notification-parse";
import {
  BANK_ENABLED_KEY,
  BANK_EVENT,
  BANK_HANDLED_KEY,
  BANK_SUGGESTIONS_KEY,
  mergeSuggestions,
  parseHandled,
  parseStored
} from "@/lib/bank/suggestions";
import { acknowledgeBankNotifications, BANK_CONFIG_EVENT, BANK_SOURCES_KEY, syncBankNotifications } from "@/lib/platform/android-bank";
import { isAndroidShell } from "@/lib/platform/device";
import { currentWho, readMine, writeMine } from "@/lib/storage/mine";
import { flushExtras } from "@/lib/storage/private-extras";

export function BankWatch() {
  useEffect(() => {
    if (!isAndroidShell()) return;
    let revision = 0;
    let warned = false;
    let full = false;
    async function sync(ticket: number) {
      const owner = currentWho();
      const enabled = readMine(BANK_ENABLED_KEY) === "1";
      const active = () => revision === ticket && owner === currentWho() && readMine(BANK_ENABLED_KEY) === "1";
      const sources = readMine(BANK_SOURCES_KEY) ?? "";
      const items = await syncBankNotifications(owner, enabled, false, sources);
      if (!enabled || !active()) return;
      const now = Date.now();
      const raw = readMine(BANK_SUGGESTIONS_KEY);
      const stored = parseStored(raw);
      const parsed = items.map(item => ({ item, row: parseBankNotification(item) }));
      const fresh = parsed.map(pair => pair.row).filter((row): row is BankSuggestion => row !== null);
      const handled = parseHandled(readMine(BANK_HANDLED_KEY));
      const merged = mergeSuggestions(stored, fresh, now, handled);
      const next = JSON.stringify(merged);
      if (fresh.length || (raw && raw !== next)) {
        writeMine(BANK_SUGGESTIONS_KEY, next);
        await flushExtras();
        if (!active()) return;
        if (raw !== next) window.dispatchEvent(new Event(BANK_EVENT));
      }
      const accepted = new Set([...handled, ...merged.map(row => row.id)]);
      const ack = parsed.filter(({ row }) => !row || accepted.has(row.id) || row.at < now - 14 * 86400000).map(pair => pair.item);
      if (ack.length < items.length && !full) {
        toast.warning(getClientLocale() === "en" ? "Review the pending bank suggestions to load the next batch." : "Разберите предложения банка, чтобы загрузить следующие.");
      }
      full = ack.length < items.length;
      if (ack.length) await acknowledgeBankNotifications(owner, ack);
      warned = false;
    }
    // On storage failure leave the native batch intact for the next foreground event.
    const look = () => void sync(++revision).catch(() => {
      if (!warned) toast.warning(getClientLocale() === "en" ? "Cannot update bank suggestions. Retrying." : "Не удалось обновить предложения банка. Повторим автоматически.");
      warned = true;
    });
    look();
    const again = () => {
      if (document.visibilityState === "visible") void look();
    };
    const timer = window.setInterval(() => {
      if (readMine(BANK_ENABLED_KEY) === "1" || warned) again();
    }, 15000);
    document.addEventListener("visibilitychange", again);
    window.addEventListener(BANK_CONFIG_EVENT, look);
    return () => {
      revision++;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(BANK_CONFIG_EVENT, look);
    };
  }, []);
  return null;
}
