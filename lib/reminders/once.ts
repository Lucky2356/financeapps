import type { ReminderItem } from "./plan";
import { readMine, writeMine } from "@/lib/storage/mine";

const ONCE_KEY = "reminders-once";

export function readReminderTimes(): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(readMine(ONCE_KEY) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([key, at]) =>
      (key.startsWith("pay:") || key.startsWith("limit:")) && Number.isFinite(at)));
  } catch {
    return {};
  }
}

// Android replaces its entire schedule. Keep elapsed reminders for deduplication
// and future ones only if they survived the replacement.
export function rememberSchedule(items: readonly ReminderItem[], now = new Date()) {
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")].join("-");
  const next: Record<string, number> = {};
  for (const [key, at] of Object.entries(readReminderTimes())) {
    if (at > now.getTime()) continue;
    if (key.startsWith("limit:" + day.slice(0, 7) + ":") ||
        (key.startsWith("pay:") && key.slice(-10) >= day)) next[key] = at;
  }
  for (const item of items) {
    if (item.key.startsWith("limit:") || item.key.startsWith("pay:")) next[item.key] = item.at;
  }
  writeMine(ONCE_KEY, JSON.stringify(next));
}
