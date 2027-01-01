"use client";

import { apiClient } from "@/lib/api/client";
import { listBackupFiles, removeBackupFile, writeBackupFile } from "@/lib/files/app-folder";
import { readMine, writeMine } from "@/lib/storage/mine";
import { DEVICE_ONLY_SUFFIX } from "@/lib/storage/SyncingStorageAdapter";
import { encryptBackupText } from "@/lib/backup/encryption";
import { apiText } from "@/lib/i18n/api-text";
import {
  backupFileName,
  DEFAULT_AUTO_BACKUP,
  selectBackupsToDelete,
  type AutoBackupConfig
} from "@/lib/backup/auto-backup";

const CONFIG_KEY = "auto-backup-config";
const LAST_RUN_KEY = "auto-backup-last-run";

export function loadAutoBackupConfig(): AutoBackupConfig {
  try {
    const raw = readMine(CONFIG_KEY);
    if (raw) {
      const previous = JSON.parse(raw) as Partial<AutoBackupConfig>;
      // Preserve scheduled backups from before encryption was added.
      return {
        ...DEFAULT_AUTO_BACKUP,
        ...previous,
        encrypt: previous.encrypt ?? (!previous.frequency || previous.frequency === "off")
      };
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_AUTO_BACKUP;
}

export function saveAutoBackupConfig(config: AutoBackupConfig): void {
  const value = JSON.stringify(config);
  writeMine(CONFIG_KEY, value);
  if (readMine(CONFIG_KEY) !== value) throw new Error(apiText("backup.error"));
}

export function getLastBackupRun(): string | null {
  try {
    return readMine(LAST_RUN_KEY);
  } catch {
    return null;
  }
}

export function setLastBackupRun(iso: string): void {
  try {
    writeMine(LAST_RUN_KEY, iso);
  } catch {
    /* ignore */
  }
}

/**
 * Пароль к копиям по расписанию — где он лежит и от чего это защищает.
 *
 * Копия по расписанию пишется без человека: при запуске приложения, когда
 * подошёл срок. Спросить пароль в этот момент не у кого, значит, он обязан
 * лежать на устройстве. Лежит он так:
 *
 *   — в хранилище приложения, а не в общих мелочах (readMine): хранилище
 *     запечатано ключом книги, и пароль на диске так же нечитаем, как сами
 *     счета, пока книга заперта;
 *   — под приставкой DEVICE_ONLY_SUFFIX: слой синхронизации такие ключи не
 *     отправляет, на службу и на другие устройства пароль не уезжает;
 *   — у каждого человека свой (хранилище разделено по людям ниже).
 *
 * В резервную копию он тоже не попадает: /backup выгружает документ книги, а
 * не всё хранилище. Копию по-прежнему открывает ТОЛЬКО пароль — на новом
 * устройстве его вводят руками, ключ книги для этого не нужен.
 *
 * ЦЕНА, сказанная честно. Шифрование защищает копию там, куда она уехала: в
 * облачной папке, в переписке, на флешке. От того, кто сидит за ЭТИМ
 * устройством с отпертым приложением, оно не защищает — у него и так все
 * данные на экране, а пароль к копиям лежит рядом. Это то же, что сказано
 * человеку под переключателем.
 */
const PASSWORD_KEY = `autoBackupPassword${DEVICE_ONLY_SUFFIX}`;

// Хранилище берётся при обращении, а не при загрузке модуля — как в
// local-copies.ts: настройки и планировщик тянут этот файл рано, а замку
// незачем собираться ради того, кто копий не шифрует.
async function deviceVault() {
  const { vaultStorage } = await import("@/lib/vault/runtime");
  return vaultStorage;
}

/** Сохранённый на этом устройстве пароль к копиям по расписанию, если он есть. */
export async function loadAutoBackupPassword(): Promise<string | null> {
  const stored = await (await deviceVault()).getItem<string>(PASSWORD_KEY);
  return typeof stored === "string" && stored ? stored : null;
}

/** Запомнить пароль на этом устройстве; null — забыть. */
export async function saveAutoBackupPassword(password: string | null): Promise<void> {
  const vault = await deviceVault();
  if (password) await vault.setItem(PASSWORD_KEY, password);
  else await vault.removeItem(PASSWORD_KEY);
}

// Desktop file IO for scheduled local backups. Writes a timestamped JSON
// snapshot of the full local state into the configured folder and rotates old
// files so only `keep` remain. Files go through the Rust commands in
// lib/files/app-folder.ts, which touch only the app's own backup files.

export async function runAutoBackup(config: AutoBackupConfig): Promise<string | null> {
  if (config.frequency === "off" || !config.folder) return null;
  // Пароль — до выгрузки книги и до записи. Шифрование включено, а пароля нет
  // (стёрли данные, устройство подключили к чужой книге) — копия НЕ пишется
  // открытой молча: человек выбрал, чтобы в папке открытых копий не было.
  const password = config.encrypt ? await loadAutoBackupPassword() : null;
  if (config.encrypt && !password) throw new Error(apiText("api.backup.autoNoPassword"));
  const books = await apiClient.get("/backup/profiles");
  // A separate rotation namespace per installation, user and book. Never
  // rotate legacy files, which lack that identity and may be another PC's.
  const ownerKey = "auto-backup-owner";
  let owner = readMine(ownerKey);
  if (!owner || !/^[a-f0-9]{12}$/.test(owner)) {
    owner = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    writeMine(ownerKey, owner);
  }
  const folder = config.folder;
  const exportedAt = new Date();
  const recent = new Map<string, string>();
  const entries = books.profiles;
  if (!Array.isArray(entries) || !entries.length) throw new Error(apiText("api.backup.notBackup"));
  for (const { profile, backup } of entries) {
    const plain = JSON.stringify({ exportedAt: exportedAt.toISOString(), profile, backup });
    const payload = password ? await encryptBackupText(plain, password) : plain;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(profile.id));
    const book = Array.from(new Uint8Array(digest).slice(0, 6), n => n.toString(16).padStart(2, "0")).join("");
    const prefix = "financeapps-backup-" + owner + "-" + book + "-";
    const name = backupFileName(exportedAt).replace("financeapps-backup-", prefix)
      .replace(".json", "-" + crypto.randomUUID().slice(0, 8) + ".json");
    await writeBackupFile(folder, name, payload);
    recent.set(prefix, name);
  }
  const names = await listBackupFiles(folder);
  for (const [prefix, current] of recent) {
    const older = names.filter(name => name.startsWith(prefix) && name !== current);
    for (const stale of selectBackupsToDelete(older, Math.max(0, config.keep - 1))) {
      await removeBackupFile(folder, stale);
    }
  }
  return recent.values().next().value ?? null;
}
