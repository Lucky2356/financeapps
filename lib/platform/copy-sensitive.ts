import { toast } from "sonner";
import { getClientLocale } from "@/lib/i18n/client-locale";

export function clipboardNotice() {
  return getClientLocale() === "en"
    ? "Clipboard history may keep a copy and sync it to other devices."
    : "История буфера обмена может сохранить копию и передать её на другие устройства.";
}

export async function copySensitive(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    toast.error(getClientLocale() === "en" ? "Could not copy. Check clipboard access." : "Не удалось скопировать. Проверьте доступ к буферу обмена.");
    return false;
  }
}
