"use client";

// Замок в настройках: чем открывается эта книга и что с этим можно сделать.

import { protectPhone } from "@/lib/platform/phone-privacy";
import { readMine, writeMine } from "@/lib/storage/mine";
import { isAndroidShell } from "@/lib/platform/device";
import { Fingerprint, Lock, LockOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tellVaultPush } from "@/components/sync/vault-change-watch";
import { RecoveryWords } from "@/components/vault/recovery-words";
import { announceVaultChanged } from "@/components/vault/vault-gate";
import { useI18n } from "@/lib/i18n/context";
import { biometricAvailable } from "@/lib/vault/biometric";
import { accountService, changeVaultPassword } from "@/lib/vault/runtime";

export function VaultPanel() {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [android, setAndroid] = useState(false);
  useEffect(() => { void Promise.resolve().then(() => setAndroid(isAndroidShell())); }, []);
  const [remembered, setRemembered] = useState<boolean | null>(null);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  // Отпечаток: есть ли датчик с отпечатками, включён ли вход, и пароль для
  // включения (ключ данных нужно достать заново — без пароля его не взять).
  const [canBiometric, setCanBiometric] = useState(false);
  const [biometricOn, setBiometricOn] = useState(false);
  const [biometricPassword, setBiometricPassword] = useState("");
  const [askingPassword, setAskingPassword] = useState(false);

  useEffect(() => {
    void Promise.resolve().then(async () => {
      setRemembered(await accountService.remembered());
      setHasPassword(await accountService.hasPassword());
      setCanBiometric(await biometricAvailable());
      setBiometricOn(await accountService.biometricEnabled());
    });
  }, []);

  async function enableBiometric(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const done = await accountService.enableBiometric(biometricPassword, {
        title: t("bio.promptEnable"),
        cancel: t("common.cancel")
      });
      if (done.ok) {
        setBiometricOn(true);
        setAskingPassword(false);
        toast.success(t("bio.enabled"));
      } else if (done.why !== "cancelled") {
        toast.error(done.detail || t("bio.failed"));
      }
    } catch {
      toast.error(t("vault.unlock.wrong"));
    } finally {
      setBiometricPassword("");
      setBusy(false);
    }
  }

  /**
   * Задать пароль записи, заведённой без него.
   *
   * Отдельно от смены пароля, и не для красоты: менять нечего — случайного
   * пароля не знает никто, включая приложение. Ставится он кодом
   * восстановления, который лежит в памяти устройства ровно для этого.
   */
  async function setFirstPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const { recoveryCode } = await accountService.setPassword(next);
      // Код восстановления показывается ЗДЕСЬ: пароль появился только что, и
      // других слов, которыми его заменить, человек не видел ни разу.
      setRecovery(recoveryCode);
      setNext("");
      setHasPassword(true);
      setRemembered(false);
      toast.success(t("vault.settings.passwordSet"));
    } catch (cause) {
      toast.error((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      // У себя — сразу; на службе синхронизации прежний пароль иначе продолжал
      // бы пускать. Что вышло там, говорится отдельной строкой.
      const server = await changeVaultPassword(current, next);
      setCurrent("");
      setNext("");
      toast.success(t("vault.settings.changed"));
      tellVaultPush(server, t);
    } catch (cause) {
      toast.error((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lock className="size-4" />
          {t("vault.settings.title")}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t("vault.settings.desc")}</p>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="space-y-2">
          {remembered === null ? null : (
            <p className="text-sm">
              {t(remembered ? "vault.settings.remembered" : "vault.settings.asks")}
            </p>
          )}
          {remembered && hasPassword ? (
            <Button
              type="button"
              variant="secondary"
              // Надпись длинная, а кнопки не переносят строк: в окне 360 px
              // она вылезала за правый край. На узком — во всю ширину и с
              // переносом, на широком — по содержимому, как все остальные.
              className="h-auto w-full whitespace-normal py-2 sm:w-auto"
              onClick={async () => {
                await accountService.forgetDevice();
                setRemembered(false);
                toast.success(t("vault.settings.forgotten"));
              }}
            >
              {t("vault.settings.forget")}
            </Button>
          ) : null}
        </div>

        {recovery ? <RecoveryWords code={recovery} onDone={() => setRecovery(null)} /> : null}

        {hasPassword === false ? (
          <form onSubmit={setFirstPassword} className="space-y-3 border-t pt-4">
            <p className="text-sm text-muted-foreground">{t("vault.settings.noPassword")}</p>
            <div className="space-y-2">
              <Label htmlFor="vault-first">{t("vault.settings.next")}</Label>
              <Input
                id="vault-first"
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(event) => setNext(event.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={busy}>
              {t("vault.settings.setPassword")}
            </Button>
          </form>
        ) : null}

        <form
          onSubmit={changePassword}
          className={`space-y-3 border-t pt-4 ${hasPassword === false ? "hidden" : ""}`}
        >
          <div className="space-y-2">
            <Label htmlFor="vault-current">{t("vault.settings.current")}</Label>
            <Input
              id="vault-current"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="vault-next">{t("vault.settings.next")}</Label>
            <Input
              id="vault-next"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
              required
            />
          </div>
          <Button type="submit" disabled={busy}>
            {t("vault.settings.change")}
          </Button>
        </form>

        {/* Вход по отпечатку — только на телефоне с отпечатками и только при
            заданном пароле: без пароля и так ничего не спрашивают. */}
        {canBiometric && hasPassword ? (
          <div className="space-y-3 border-t pt-4" data-testid="biometric-row">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Fingerprint className="size-4 text-primary" />
                  {t("bio.title")}
                </p>
                <p className="text-xs text-muted-foreground">{t("bio.hint")}</p>
              </div>
              {biometricOn ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    await accountService.disableBiometric();
                    setBiometricOn(false);
                    toast.success(t("bio.disabled"));
                  }}
                >
                  {t("bio.turnOff")}
                </Button>
              ) : (
                <Button type="button" size="sm" onClick={() => setAskingPassword((was) => !was)}>
                  {t("bio.turnOn")}
                </Button>
              )}
            </div>
            {askingPassword && !biometricOn ? (
              <form onSubmit={enableBiometric} className="space-y-2">
                <Label htmlFor="bio-password">{t("bio.password")}</Label>
                <Input
                  id="bio-password"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  value={biometricPassword}
                  onChange={(event) => setBiometricPassword(event.target.value)}
                  required
                />
                <Button type="submit" disabled={busy} className="w-full sm:w-auto">
                  {t("bio.confirm")}
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}

        {android && <div className="space-y-3 border-t pt-4 text-sm">
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" defaultChecked={localStorage.getItem("protected-screen") === "1"} onChange={async event => {
              const box = event.currentTarget;
              const enabled = box.checked;
              box.disabled = true;
              try {
                const { invoke } = await import("@tauri-apps/api/core");
                await invoke("plugin:installer|screen_privacy", { enabled });
                localStorage.setItem("protected-screen", enabled ? "1" : "0");
              } catch { box.checked = !enabled; toast.error(t("set.saveError")); }
              finally { box.disabled = false; }
            }}/>
            {en ? "Block screenshots and app previews" : "Запретить снимки экрана и предпросмотр приложения"}
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" defaultChecked={readMine("reminder-details") === "1"} onChange={event => {
              if (!event.target.checked) void protectPhone("privacy");
              writeMine("reminder-details", event.target.checked ? "1" : "0");
              void import("@/components/phone-reminders").then(m => m.refreshPhoneReminders()).catch(() => toast.error(t("set.saveError")));
            }}/>
            {en ? "Include names and amounts in Android reminders" : "Показывать названия и суммы в напоминаниях Android"}
          </label>
        </div>}
        {hasPassword && <label className="grid gap-2 border-t pt-4 text-sm">
          {en ? "Lock the book automatically" : "Автоматически блокировать книгу"}
          <select className="min-h-11 rounded-xl border bg-background px-3" defaultValue={readMine("idle-lock") ?? "0"} onChange={event => {
            writeMine("idle-lock", event.target.value);
            window.dispatchEvent(new Event("idle-lock-change"));
          }}>
            <option value="0">{en ? "Manually" : "Только вручную"}</option>
            <option value="-1">{en ? "When minimized" : "При сворачивании"}</option>
            {[1,5,15,30].map(n => <option key={n} value={n}>{en ? "After " + n + " min of inactivity" : "Через " + n + " мин бездействия"}</option>)}
          </select>
        </label>}
        {/* «Запереть» — то же, что выйти: ключ уходит из памяти, устройство
            забывает его, и данные снова спрашивают пароль.
            У записи БЕЗ пароля отпирать потом нечем, поэтому кнопки нет вовсе.
            Служба такой вызов тоже отклоняет — надеяться на то, что экран не
            ошибётся, нельзя. */}
        <div className={`border-t pt-4 ${hasPassword === false ? "hidden" : ""}`}>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              await accountService.lock();
              announceVaultChanged();
            }}
          >
            <LockOpen className="mr-2 size-4" />
            {t("vault.settings.lock")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
