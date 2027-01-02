import { cancelReminders, redactReminders, updateWidget } from "@/lib/platform/android-notify";
import { isAndroidShell } from "@/lib/platform/device";
import { rememberSchedule } from "@/lib/reminders/once";

export async function clearPhoneSchedule() {
  rememberSchedule([]);
  await cancelReminders();
}

// The launcher and alarm manager outlive the WebView, including a full reload
// when switching books. Drain in-flight writes before cleaning either surface.
let revision = 0;
let blocked = false;
let pending: Promise<unknown> | undefined;

export function resumePhoneUpdates() {
  blocked = false;
}

export function nextPhoneUpdate() {
  return blocked ? null : ++revision;
}

export function currentPhoneUpdate(ticket: number) {
  return !blocked && ticket === revision;
}

export function writePhoneUpdate<T>(ticket: number, write: () => Promise<T>) {
  const run = () => currentPhoneUpdate(ticket) ? write() : undefined;
  const result = pending ? pending.then(run) : Promise.resolve(run());
  pending = result.catch(() => undefined);
  return result;
}

export async function protectPhone(mode: "lock" | "switch" | "privacy") {
  if (!isAndroidShell()) return;
  if (mode !== "privacy") blocked = true;
  revision++;
  const clear = () => Promise.all([
    updateWidget("••••", ""),
    mode === "switch" ? clearPhoneSchedule() : redactReminders()
  ]);
  pending = (pending ? pending.then(clear) : clear()).catch(() => undefined);
  await pending;
}
