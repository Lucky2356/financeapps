"use client";

// На подключаемом устройстве уже есть свои записи.
//
// Подключение приносит ключ и данные другого устройства. Свои записи здесь
// зашифрованы своим ключом, и после подключения открыть их было бы нечем —
// поэтому раньше приложение просто отказывало: «выгрузите копию, очистите
// данные, подключитесь заново». Три похода по настройкам ради одного решения.
//
// Теперь решение спрашивается здесь же: сохранить копию и заменить, заменить
// без копии или передумать. Стирается только ЭТО устройство — данные того, к
// которому подключаемся, и есть то, что сюда приедет.

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api/client";
import type { ProfilesBackup } from "@/lib/api/LocalApiClient";
import { todayDay } from "@/lib/transactions/date";
import { createFileSystemAdapter } from "@/lib/files/createFileSystemAdapter";
import type { FileSystemAdapter } from "@/lib/files/FileSystemAdapter";
import { useI18n } from "@/lib/i18n/context";
import { forgetMyData } from "@/lib/storage/mine";
import { BackupSaveDialog } from "@/components/import/backup-save-dialog";
import { encryptBackupText } from "@/lib/backup/encryption";
import { isTauriShell } from "@/lib/platform/env";
import { carryOver } from "@/lib/sync/carry-over";


/** Имя профиля в имени файла: без знаков, которые запрещены в именах файлов. */
function fileSafe(name: string): string {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "-")
      .slice(0, 40) || "profile"
  );
}

/**
 * Сохранить копию всех профилей в файлы — по файлу на профиль.
 *
 * По файлу, а не одним: «Восстановить из копии» принимает книгу ОДНОГО
 * профиля, и файл со всеми профилями сразу восстановить было бы нечем. Раньше
 * сохранялся только текущий профиль, и «Сохранить копию и заменить» стирало
 * остальные без всякой копии. Каждый файл восстанавливается в выбранный
 * профиль обычной кнопкой.
 *
 * false — человек закрыл одно из окон сохранения: копии нет, и стирать нельзя.
 */
export async function saveProfilesToFiles(
  fileSystem: FileSystemAdapter,
  all: ProfilesBackup,
  password: string | null = null
): Promise<boolean> {
  const day = todayDay();
  if (all.profiles.length === 0) return false;
  for (const [index, entry] of all.profiles.entries()) {
    const name =
      entry.profile.id === all.activeProfileId
        ? `financial-assistant-backup-${day}.json`
        : `financial-assistant-backup-${day}-${index + 1}-${password ? "profile" : fileSafe(entry.profile.name)}.json`;
    const content = JSON.stringify(entry.backup, null, 2);
    const saved = await fileSystem.saveTextFile(
      name,
      password ? await encryptBackupText(content, password) : content,
      "application/json;charset=utf-8"
    );
    if (!saved) return false;
  }
  return true;
}

export function ReplaceLocal({
  onReplaced,
  onCancel
}: {
  /** Записи стёрты — можно подключаться. */
  onReplaced: () => void;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  const fileSystem = useMemo(() => createFileSystemAdapter(), []);
  const [busy, setBusy] = useState(false);
  const [protect, setProtect] = useState<"merge" | "replace" | null>(null);

  /**
   * Свои записи — в память, чтобы после подключения добавить их к общим. Все
   * профили, а не только текущий: очистка ниже стирает каждый, а копия перед
   * очисткой подключения не переживёт (см. lib/sync/carry-over.ts).
   */
  async function merge(password: string | null = null) {
    setBusy(true);
    try {
      const backup = await apiClient.get("/backup/profiles");
      if (isTauriShell() && !(await saveProfilesToFiles(fileSystem, backup, password))) return;
      carryOver(backup);
      await apiClient.delete("/storage/clear");
      await forgetMyData();
      onReplaced();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function replace(withBackup: boolean, password: string | null = null) {
    setBusy(true);
    try {
      if (withBackup) {
        const saved = await saveProfilesToFiles(
          fileSystem,
          await apiClient.get("/backup/profiles"), password
        );
        // Закрыл окно сохранения — значит, копии нет, и стирать нельзя.
        if (!saved) return;
        toast.success(t("imp.toast.backupSaved"));
      }
      await apiClient.delete("/storage/clear");
      await forgetMyData();
      onReplaced();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4"
      data-testid="replace-local"
    >
      <BackupSaveDialog open={protect !== null} onOpenChange={open => { if (!open) setProtect(null); }}
        onSave={async password => {
          if (protect === "merge") await merge(password);
          else if (protect === "replace") await replace(true, password);
          setProtect(null);
        }} />
      <p className="text-sm font-medium">{t("sync2.replace.title")}</p>
      <p className="text-sm text-muted-foreground">{t("sync2.replace.desc")}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="button" disabled={busy} onClick={() => isTauriShell() ? setProtect("merge") : void merge()}>
          {t("sync2.replace.merge")}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setProtect("replace")}>
          {t("sync2.replace.withBackup")}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void replace(false)}>
          {t("sync2.replace.without")}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
