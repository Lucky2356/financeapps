"use client";

// Забрать накопленные уведомления банка у телефона и превратить в предложения.
//
// При запуске и каждый раз, когда приложение снова на экране: заплатили в
// магазине, открыли приложение — трата уже ждёт на главной. Включается в
// настройках («Траты из уведомлений банка»); выключено — остановить сбор.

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
import { acknowledgeBankNotifications, BANK_CONFIG_EVENT, syncBankNotifications } from "@/lib/platform/android-bank";
import { isAndroidShell } from "@/lib/platform/device";
import { currentWho, readMine, writeMine } from "@/lib/storage/mine";
import { flushExtras } from "@/lib/storage/private-extras";

export function BankWatch() {
  useEffect(() => {
    if (!isAndroidShell()) return;
    let revision = 0;
    async function sync(ticket: number) {
      const owner = currentWho();
      const enabled = readMine(BANK_ENABLED_KEY) === "1";
      const active = () => revision === ticket && owner === currentWho() && readMine(BANK_ENABLED_KEY) === "1";
      const items = await syncBankNotifications(owner, enabled);
      if (!enabled || !active() || !items.length) return;
      const fresh = items
        .map((item) => parseBankNotification(item))
        .filter((item): item is BankSuggestion => item !== null);
      if (fresh.length) {
        const merged = mergeSuggestions(
          parseStored(readMine(BANK_SUGGESTIONS_KEY)),
          fresh,
          Date.now(),
          parseHandled(readMine(BANK_HANDLED_KEY))
        );
        writeMine(BANK_SUGGESTIONS_KEY, JSON.stringify(merged));
        await flushExtras();
        if (!active()) return;
        window.dispatchEvent(new Event(BANK_EVENT));
      }
      await acknowledgeBankNotifications(owner, items);
    }
    // On storage failure leave the native batch intact for the next foreground event.
    const look = () => void sync(++revision).catch(() => undefined);
    look();
    const again = () => {
      if (document.visibilityState === "visible") void look();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener(BANK_CONFIG_EVENT, look);
    return () => {
      revision++;
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(BANK_CONFIG_EVENT, look);
    };
  }, []);
  return null;
}
