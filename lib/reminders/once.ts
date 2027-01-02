import type { ReminderItem } from "./plan";
import { readMine, writeMine } from "@/lib/storage/mine";

const ONCE_KEY = "reminders-once";

type Times = Record<string, number>;

function schedules() {
  const books = new Map<string, Times>();
  try {
    const raw: unknown = JSON.parse(readMine(ONCE_KEY) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return books;
    for (const [id, times] of Object.entries(raw)) {
      // Old flat timestamps have no reliable owner. They must never block
      // a reminder in an unrelated book.
      if (!times || typeof times !== "object" || Array.isArray(times)) continue;
      books.set(id, Object.fromEntries(Object.entries(times as Times).filter(([key, at]) =>
        (key.startsWith("pay:") || key.startsWith("limit:")) && Number.isFinite(at))));
    }
  } catch {
    return books;
  }
  return books;
}

export function readReminderTimes(profileId: string): Times {
  return schedules().get(profileId) ?? {};
}

// Android replaces its entire schedule. Keep elapsed reminders for deduplication
// and future ones only if they survived the replacement.
export function rememberSchedule(items: readonly ReminderItem[], now = new Date(), profileId?: string) {
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")].join("-");
  const books = schedules();
  for (const [id, times] of books) {
    for (const [key, at] of Object.entries(times)) {
      const current = key.startsWith("limit:" + day.slice(0, 7) + ":") ||
        (key.startsWith("pay:") && key.slice(-10) >= day);
      if (at > now.getTime() || !current) delete times[key];
    }
    if (!Object.keys(times).length) books.delete(id);
  }
  if (profileId) {
    const next = books.get(profileId) ?? {};
    for (const item of items) {
      if (item.key.startsWith("limit:") || item.key.startsWith("pay:")) next[item.key] = item.at;
    }
    if (Object.keys(next).length) books.set(profileId, next);
  }
  writeMine(ONCE_KEY, JSON.stringify(Object.fromEntries(books)));
}
