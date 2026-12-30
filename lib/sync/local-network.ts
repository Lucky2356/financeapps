import { isAndroidShell } from "@/lib/platform/device";
import { apiText } from "@/lib/i18n/api-text";

// URL normalizes shorthand IPv4, brackets and IPv6 compression.
export function localServer(base: string): boolean {
  let host: string;
  try {
    host = new URL(base).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return false;
  }
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (host.startsWith("[")) {
    const mapped = /^\[::ffff:([a-f0-9]+):/.exec(host);
    if (!mapped) return /^\[(?:f[cd]..|fe[89ab].):/.test(host);
    const prefix = parseInt(mapped[1], 16);
    host = [prefix >> 8, prefix & 255, 0, 0].join(".");
  }
  if (/^\d+\./.test(host) && /^[0-9.]+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return !host.includes(".") || /\.(local|lan|home\.arpa)$/.test(host);
}

export async function ensureLocalNetwork(base: string) {
  if (!isAndroidShell()) return;
  let host = "";
  if (!localServer(base)) {
    try {
      host = new URL(base).hostname.toLowerCase().replace(/\.$/, "");
    } catch {
      return;
    }
    if (!host || host === "localhost" || host.endsWith(".localhost") ||
        host.startsWith("[") || /^[0-9.]+$/.test(host)) return;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  const result = await invoke<{ granted: boolean }>("plugin:installer|local_network", { host });
  if (!result.granted) throw new Error(apiText("api.sync.lanPermission"));
}
