"use client";

// Траты из уведомлений банка — обёртки команд InstallerPlugin.kt.
// Вне Android и в сборках без этих команд (старее 2.5) — молча ничего.

import type { BankNotification } from "@/lib/bank/notification-parse";
import { isAndroidShell } from "@/lib/platform/device";

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isAndroidShell()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<T>(`plugin:installer|${command}`, args);
  } catch {
    return null;
  }
}

export type BankStatus = {
  granted: boolean;
  connected: boolean;
  problem: boolean;
  full: boolean;
  candidates: string;
};

export const BANK_SOURCES_KEY = "bank-sources";

export async function bankStatus(): Promise<BankStatus | null> {
  const result = await call<BankStatus>("bank_status");
  return typeof result?.granted === "boolean" ? result : null;
}

/** Дан ли доступ к уведомлениям; null — не Android или старая сборка. */
export async function bankAccess(): Promise<boolean | null> {
  const answer = await call<{ granted?: boolean }>("bank_status");
  return answer ? Boolean(answer.granted) : null;
}

/** Открыть экран «Доступ к уведомлениям» в настройках телефона. */
export async function openBankAccess(): Promise<boolean> {
  return await call("bank_open_settings") !== null;
}

export const BANK_CONFIG_EVENT = "bank-config-changed";

type InboxItem = BankNotification & { receipt: string };

/** Reading the encrypted inbox never deletes anything until JS acknowledges it. */
export async function syncBankNotifications(owner: string, enabled: boolean, clear = false, sources = ""): Promise<InboxItem[]> {
  if (!isAndroidShell()) return [];
  const answer = await call<{ items?: string }>("bank_sync", { owner, enabled, clear, ...(enabled && sources ? { sources } : {}) });
  if (!answer?.items) throw new Error("Bank inbox unavailable");
  try {
    const list: unknown = JSON.parse(answer.items);
    return Array.isArray(list) ? list.filter((item): item is InboxItem =>
      item && item.owner === owner && typeof item.receipt === "string" && item.receipt.length > 0 &&
      typeof item.package === "string" && typeof item.app === "string" &&
      typeof item.title === "string" && typeof item.text === "string" && Number.isFinite(item.at)
    ) : [];
  } catch {
    throw new Error("Unreadable bank inbox");
  }
}

export async function acknowledgeBankNotifications(owner: string, items: readonly Pick<InboxItem, "receipt">[]) {
  const answer = await call("bank_ack", { owner, receipts: items.map(item => item.receipt).join(",") });
  if (answer === null) throw new Error("Bank receipt unavailable");
}
