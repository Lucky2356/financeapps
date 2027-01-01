"use client";

import { useEffect, useState } from "react";

import { eveningReminderOn } from "@/components/phone-reminders";
import { BANK_ENABLED_KEY } from "@/lib/bank/suggestions";
import { bankStatus, type BankStatus, BANK_CONFIG_EVENT } from "@/lib/platform/android-bank";
import {
  configureLoli,
  LOLI_EVENT,
  loliStatus,
  type LoliStatus
} from "@/lib/platform/android-loli";
import { isAndroidShell } from "@/lib/platform/device";
import { readMine } from "@/lib/storage/mine";

/**
 * То, что есть только на телефоне: вечернее напоминание, траты из уведомлений
 * банка и Лоли. Живёт в SettingsForm, а не в разделе «Финансы», — чтобы
 * состояние и проверки доступа переживали переход между разделами.
 */
export function usePhoneFeatures() {
  // Вечернее напоминание — только на телефоне и только на этом телефоне.
  const [onPhone] = useState(isAndroidShell);
  const [evening, setEvening] = useState(eveningReminderOn);
  // Траты из уведомлений банка: включено ли здесь и дал ли Android доступ.
  const [bankOn, setBankOn] = useState(() => readMine(BANK_ENABLED_KEY) === "1");
  const [bankInfo, setBankInfo] = useState<BankStatus | null>(null);
  useEffect(() => {
    if (!onPhone) return;
    let active = true;
    const check = () => void bankStatus().then(info => { if (active) setBankInfo(info); });
    check();
    // Вернулись из настроек телефона — узнать, дали ли доступ.
    const again = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener(BANK_CONFIG_EVENT, check);
    const timer = bankOn ? window.setInterval(again, 15000) : undefined;
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(BANK_CONFIG_EVENT, check);
    };
  }, [onPhone, bankOn]);
  // Лоли — голосовой помощник: стоит ли на телефоне, её ли подпись, что разрешено.
  const [loli, setLoli] = useState<LoliStatus | null>(null);
  useEffect(() => {
    if (!onPhone) return;
    const check = () => void loliStatus().then(setLoli);
    check();
    const again = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [onPhone]);
  function changeLoli(patch: Partial<Pick<LoliStatus, "enabled" | "auto" | "share">>) {
    if (!loli?.installed || !loli.trusted) return;
    const next = { ...loli, ...patch };
    setLoli(next);
    // Записали — и сразу обменялись: забрать присланное и оставить сводку,
    // не дожидаясь следующей правки в учёте.
    void configureLoli({ enabled: next.enabled, auto: next.auto, share: next.share }).then(() =>
      window.dispatchEvent(new Event(LOLI_EVENT))
    );
  }

  return { onPhone, evening, setEvening, bankOn, setBankOn, bankGranted: bankInfo?.granted ?? null, bankInfo, loli, changeLoli };
}

export type PhoneFeatures = ReturnType<typeof usePhoneFeatures>;
