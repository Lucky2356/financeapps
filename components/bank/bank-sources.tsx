"use client";

import { useState, useSyncExternalStore } from "react";
import { subscribeUnread, unreadAlerts } from "@/lib/bank/unread";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/context";
import { BANK_EVENT, BANK_SUGGESTIONS_KEY, parseStored } from "@/lib/bank/suggestions";
import { LOLI_PREFIX } from "@/lib/loli/inbox";
import {
  BANK_CONFIG_EVENT,
  acknowledgeBankNotifications,
  BANK_SOURCES_KEY,
  openBankAccess,
  syncBankNotifications,
  type BankStatus
} from "@/lib/platform/android-bank";
import { currentWho, readMine, writeMine } from "@/lib/storage/mine";
import { flushExtras } from "@/lib/storage/private-extras";

export function BankSources({ status, enabled }: { status: BankStatus | null; enabled: boolean }) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const hidden = useAmountsHidden();
  const unread = useSyncExternalStore(subscribeUnread, () => unreadAlerts(currentWho()), () => unreadAlerts(""));
  const [selected, setSelected] = useState(() => (readMine(BANK_SOURCES_KEY) ?? "").split(",").filter(Boolean));
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const candidates = Array.from(new Set([...selected, ...(status?.candidates ?? "").split(",").filter(Boolean)]));
  const failed = () => toast.error(en ? "Could not update notification settings. Try again." : "Не удалось обновить настройки уведомлений. Попробуйте ещё раз.");
  async function save(next: string[], clear = false) {
    setBusy(true);
    const owner = currentWho();
    try {
      if (clear) {
        const keep = parseStored(readMine(BANK_SUGGESTIONS_KEY)).filter(item => item.id.startsWith(LOLI_PREFIX));
        writeMine(BANK_SUGGESTIONS_KEY, JSON.stringify(keep));
        await flushExtras();
        if (owner !== currentWho()) return;
        window.dispatchEvent(new Event(BANK_EVENT));
        await syncBankNotifications(owner, false, true);
        if (owner !== currentWho()) return;
        setConfirmClear(false);
      }
      writeMine(BANK_SOURCES_KEY, next.join(","));
      await flushExtras();
      if (owner !== currentWho()) return;
      setSelected(next);
      window.dispatchEvent(new Event(BANK_CONFIG_EVENT));
      if (clear) toast.success(en ? "Bank suggestions cleared" : "Банковские предложения удалены");
    } catch {
      if (owner === currentWho()) writeMine(BANK_SOURCES_KEY, selected.join(","));
      failed();
    } finally {
      setBusy(false);
    }
  }
  if (!enabled) return (
    <div className="space-y-2 px-4 pb-4 text-sm sm:px-5">
      {confirmClear && <p>{en ? "Remove all pending bank suggestions and trusted sources? Recorded transactions stay." : "Удалить все предложения банка и список источников? Записанные операции останутся."}</p>}
      <Button type="button" className="min-h-11 h-auto whitespace-normal" variant={confirmClear ? "destructive" : "outline"} disabled={busy}
        onClick={() => confirmClear ? void save([], true) : setConfirmClear(true)}>
        {confirmClear ? (en ? "Remove" : "Удалить") : (en ? "Clear bank inbox" : "Очистить предложения банка")}
      </Button>
      {confirmClear && <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirmClear(false)}>{en ? "Cancel" : "Отмена"}</Button>}
    </div>
  );
  return (
    <div className="space-y-3 px-4 pb-4 text-sm sm:px-5">
      <p role="status" className="text-muted-foreground">
        {!status ? (en ? "Cannot check notification access." : "Не удалось проверить доступ к уведомлениям.") :
          !status.granted ? t("bank.set.needAccess") :
          status.problem ? (en ? "Could not read the bank inbox." : "Не удалось прочитать очередь уведомлений.") :
          !status.connected ? (en ? "Access granted. Waiting for Android to connect." : "Доступ разрешён. Ждём подключения службы Android.") :
          (en ? "Notification service connected." : "Служба уведомлений подключена.")}
      </p>
      {status?.full && <p role="alert">{en ? "Inbox reached capacity. Check the statement for missed payments." : "Очередь заполнялась до предела. Сверьте пропущенные операции с выпиской."}</p>}
      {unread.length > 0 && (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">
            {en ? "Unrecognized alerts" : "Нераспознанные уведомления"} · {unread.length}
          </summary>
          <p className="my-2 text-muted-foreground">
            {en ? "Check your bank statement. No transactions were added. Encrypted alerts are kept for up to 14 days."
              : "Сверьте время с выпиской банка. Эти операции не записаны. Зашифрованные уведомления хранятся до 14 дней."}
          </p>
          {!hidden && <ul className="max-h-64 overflow-auto">
            {unread.map(item => <li key={item.receipt} className="flex flex-wrap items-center justify-between gap-2">
              <span>{new Date(item.at).toLocaleString(en ? "en-GB" : "ru-RU")}</span>
              <Button type="button" className="min-h-11" variant="outline" disabled={busy}
                onClick={async () => {
                  const owner = currentWho();
                  if (!unreadAlerts(owner).includes(item)) return;
                  setBusy(true);
                  try {
                    await acknowledgeBankNotifications(owner, [item]);
                    if (owner === currentWho()) window.dispatchEvent(new Event(BANK_CONFIG_EVENT));
                  } catch { failed(); } finally { setBusy(false); }
                }}>
                {en ? "Checked · dismiss" : "Сверено · убрать"}
              </Button>
            </li>)}
          </ul>}
        </details>
      )}
      {status?.granted && <fieldset className="space-y-1">
        <legend className="font-medium">{en ? "Trusted apps" : "Доверенные приложения"}</legend>
        <p className="text-muted-foreground">{en ? "After the next bank alert, select its package here. Only future alerts from checked apps will be saved. Check the package with your bank." : "После уведомления банка выберите здесь его приложение. Сверьте имя пакета с данными банка. Сохранятся только следующие уведомления от отмеченных приложений."}</p>
        {candidates.map(pkg => <label key={pkg} className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5 shrink-0" disabled={busy} checked={selected.includes(pkg)}
            onChange={event => void save(event.target.checked ? [...selected, pkg] : selected.filter(item => item !== pkg))} />
          <span className="[overflow-wrap:anywhere]">{pkg}</span>
        </label>)}
      </fieldset>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal" onClick={() => {
          void openBankAccess().then(ok => { if (!ok) failed(); });
        }}>{t("bank.set.open")}</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => window.dispatchEvent(new Event(BANK_CONFIG_EVENT))}>
          {en ? "Refresh" : "Обновить"}
        </Button>
      </div>
    </div>
  );
}
