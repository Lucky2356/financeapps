"use client";

import { decodeTextBytes } from "@/lib/files/decode-text";
import type { FilePickResult, FileSystemAdapter } from "@/lib/files/FileSystemAdapter";

/**
 * Reads the file name out of whatever the native picker returned.
 *
 * On Windows that is a real path (`C:\Users\...\backup.json`). On Android it is
 * a Storage Access Framework URI whose last segment is percent-encoded and
 * carries no useful name (`content://…/document/primary%3ADownload%2Fb.json`),
 * so decode it and take what follows the last separator.
 */
export function fileNameFromPath(path: string, fallback = "import.csv"): string {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Malformed percent-escapes — keep the raw value.
  }
  const name = decoded
    .split(/[\\/:]/)
    .pop()
    ?.trim();
  return name && /\.[a-z0-9]+$/i.test(name) ? name : fallback;
}

export class TauriFileSystemAdapter implements FileSystemAdapter {
  async pickTextFile(): Promise<FilePickResult | null> {
    const dialog = await import("@tauri-apps/plugin-dialog").catch(() => null);
    const fs = await import("@tauri-apps/plugin-fs").catch(() => null);

    if (!dialog || !fs) {
      throw new Error(
        "Tauri file plugins are not installed. Add @tauri-apps/plugin-dialog and @tauri-apps/plugin-fs for native file dialogs."
      );
    }

    const selected = await dialog.open({
      multiple: false,
      // Android ignores extension filters and shows every document; that is
      // fine, the importer validates the contents anyway.
      filters: [{ name: "Data", extensions: ["csv", "json"] }]
    });

    if (!selected || Array.isArray(selected)) return null;
    // The dialog plugin adds whatever the user picked to the fs scope, so the
    // read below is allowed even for a path outside the configured scope.
    //
    // Байты, а не readTextFile: тот декодирует только UTF-8, и выписка в cp1251
    // (Сбер, ВТБ, 1С) приходила «���� ��������» — ровно то, что браузерная
    // сборка уже обходит через decodeTextBytes. На стороне Rust read_file и
    // read_text_file — одна и та же функция чтения (read_file_inner), так что
    // content:// от выбора файла на Android открывается точно так же. Путь
    // передаётся строкой: объект URL со схемой content: плагин отвергает.
    // Some document providers cannot report a size before the first read.
    const max = /\.csv$/i.test(fileNameFromPath(selected, "")) ? 32 : 256;
    const check = (size: number) => {
      if (size > max * 1024 * 1024) throw new Error(
        navigator.language.startsWith("ru") ? "Размер файла превышает " + max + " МиБ" : "File exceeds " + max + " MiB"
      );
    };
    let length: number | undefined;
    try { length = (await fs.stat(selected)).size; } catch { /* Android content provider */ }
    if (length !== undefined) check(length);
    const bytes = await fs.readFile(selected);
    check(bytes.byteLength);

    return { name: fileNameFromPath(selected), content: decodeTextBytes(bytes) };
  }

  // The MIME type of the interface is unused here: the native sheet derives the
  // type from the extension of the suggested name.
  async saveTextFile(filename: string, content: string): Promise<boolean> {
    const dialog = await import("@tauri-apps/plugin-dialog").catch(() => null);
    const fs = await import("@tauri-apps/plugin-fs").catch(() => null);

    if (!dialog || !fs) {
      throw new Error(
        "Tauri file plugins are not installed. Add @tauri-apps/plugin-dialog and @tauri-apps/plugin-fs for native file dialogs."
      );
    }

    const extension = filename.split(".").pop();
    const target = await dialog.save({
      defaultPath: filename,
      // Gives the Android "create document" sheet a sensible type and keeps the
      // Windows save dialog's file-type dropdown meaningful.
      ...(extension
        ? { filters: [{ name: extension.toUpperCase(), extensions: [extension] }] }
        : {})
    });
    if (!target) return false;
    await fs.writeTextFile(target, content);
    return true;
  }
}
