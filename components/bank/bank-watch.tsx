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
import { publishUnread, unreadAlerts } from "@/lib/bank/unread";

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
      if (!enabled) publishUnread(owner, []);
      const items = await syncBankNotifications(owner, enabled, false, sources);
      if (!enabled || !active()) return;
      const now = Date.now();
      const raw = readMine(BANK_SUGGESTIONS_KEY);
      const stored = parseStored(raw);
      const parsed = items.map(item => {
        let unknown = false;
        const row = parseBankNotification(item, () => { unknown = true; });
        return { item, row, unknown };
      });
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
      const cutoff = now - 14 * 86400000;
      const unread = parsed.filter(pair => pair.unknown && pair.item.at >= cutoff).map(pair => pair.item);
      if (unread.length && !unreadAlerts(owner).length) {
        toast.warning(getClientLocale() === "en"
          ? "Some alerts were not recognized. Check your statement and review bank notifications in Settings."
          : "Часть уведомлений не распознана. Сверьте выписку и проверьте уведомления банка в настройках.");
      }
      publishUnread(owner, unread);
      const ack = parsed.filter(({ item, row, unknown }) =>
        item.at < cutoff || (!unknown && (!row || accepted.has(row.id)))).map(pair => pair.item);
      const overflow = ack.length + unread.length < items.length;
      if (overflow && !full) {
        toast.warning(getClientLocale() === "en" ? "Review the pending bank suggestions to load the next batch." : "Разберите предложения банка, чтобы загрузить следующие.");
      }
      full = overflow;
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
      publishUnread("", []);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(BANK_CONFIG_EVENT, look);
    };
  }, []);
  return null;
}
