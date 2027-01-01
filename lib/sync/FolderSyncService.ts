"use client";

import { apiClient } from "@/lib/api/client";
import { readSyncFile, writeSyncFile } from "@/lib/files/app-folder";
import { decryptString, encryptString } from "@/lib/sync/crypto";
import { apiText } from "@/lib/i18n/api-text";

// Server-less cross-device sync via a cloud-synced folder (Dropbox / Google
// Drive / OneDrive desktop client). The app writes an encrypted snapshot of the
// full local state into a folder the user picks; the cloud client mirrors it to
// their other machines, which pull it back. Last-write-wins — pull overwrites
// local, push overwrites the cloud copy. Desktop only (needs the Tauri fs API).

// The file itself («financeapps-sync.enc» in the folder) is read and written by
// the Rust commands in lib/files/app-folder.ts, not the fs plugin.

// Opens a native folder picker; returns the chosen path or null if cancelled.
export async function pickSyncFolder(): Promise<string | null> {
  const dialog = await import("@tauri-apps/plugin-dialog");
  const selected = await dialog.open({ directory: true, multiple: false });
  return typeof selected === "string" ? selected : null;
}

// Encrypts the current local state and writes it to the sync folder.
type ConfirmSnapshot = (date: string | null) => Promise<boolean>;

async function currentSnapshot(folder: string) {
  try {
    return await readSyncFile(folder);
  } catch (error) {
    if (String(error) === "SYNC_FILE_MISSING") return null;
    throw error;
  }
}

export async function pushToFolder(folder: string, passphrase: string, confirm?: ConfirmSnapshot): Promise<boolean> {
  const initial = await currentSnapshot(folder);
  if (initial !== null) {
    const { exportedAt, backup } = JSON.parse(await decryptString(initial, passphrase));
    if (!backup) throw new Error(apiText("api.folder.empty"));
    if (!confirm || !(await confirm(exportedAt ?? null))) return false;
  }
  const backup = await apiClient.get("/backup");
  const payload = JSON.stringify({ exportedAt: new Date().toISOString(), backup });
  const encrypted = await encryptString(payload, passphrase);
  if ((await currentSnapshot(folder)) !== initial) {
    throw new Error(apiText("sync.folderChanged"));
  }
  await writeSyncFile(folder, encrypted);
  return true;
}

export type PullResult = { exportedAt: string | null; cancelled?: boolean };

// Reads and decrypts the snapshot from the sync folder and restores it locally.
export async function pullFromFolder(folder: string, passphrase: string, confirm?: ConfirmSnapshot): Promise<PullResult> {
  let encrypted: string;
  try {
    encrypted = await readSyncFile(folder);
  } catch {
    throw new Error(apiText("api.folder.noFile"));
  }
  const decoded = await decryptString(encrypted, passphrase);
  const parsed = JSON.parse(decoded) as { exportedAt?: string; backup?: unknown };
  if (!parsed.backup) throw new Error(apiText("api.folder.empty"));
  if (confirm && !(await confirm(parsed.exportedAt ?? null))) {
    return { exportedAt: parsed.exportedAt ?? null, cancelled: true };
  }
  // /backup reads the document from the `backup` field of the request body —
  // the same shape the restore button sends. Posting the bare document made
  // every pull fail with «Файл не похож на резервную копию…».
  if (await currentSnapshot(folder) !== encrypted) throw new Error(apiText("sync.folderChanged"));
  await apiClient.post("/backup", { backup: parsed.backup });
  return { exportedAt: parsed.exportedAt ?? null };
}
