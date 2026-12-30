import { describe, expect, it, vi } from "vitest";
import { ensureLocalNetwork, localServer } from "@/lib/sync/local-network";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/lib/platform/device", () => ({ isAndroidShell: () => true }));

describe("Android LAN permission", () => {
  it.each(["192.168.1.1", "10.0.2.2", "172.31.0.2", "169.254.1.2", "PC.local.", "box.home.arpa",
    "nas", "[fd00::1]", "[fe80::a]", "[::ffff:c0a8:101]"])("local %s", host => {
    expect(localServer("https://" + host + ":5000")).toBe(true);
  });
  it.each(["localhost", "127.0.0.1", "[::1]", "172.32.0.1"])("no prompt for %s", async host => {
    invoke.mockClear();
    await ensureLocalNetwork("https://" + host);
    expect(invoke).not.toHaveBeenCalled();
  });
  it.each(["finance.internal", "finance.home", "finance.corp.example", "example.com",
    "192.168.1.1.example.org"])("checks device DNS without sharing credentials for %s", async host => {
    invoke.mockResolvedValueOnce({ granted: true });
    await ensureLocalNetwork("https://user:token@" + host + ":8443/sync?token=secret");
    expect(invoke).toHaveBeenLastCalledWith("plugin:installer|local_network", { host });
  });
  it("stops a denied private DNS destination", async () => {
    invoke.mockResolvedValueOnce({ granted: false });
    await expect(ensureLocalNetwork("https://finance.internal")).rejects.toThrow(/Android/);
  });
  it("denial stops the request and a later grant works", async () => {
    invoke.mockResolvedValueOnce({ granted: false }).mockResolvedValueOnce({ granted: true });
    await expect(ensureLocalNetwork("https://pc.local")).rejects.toThrow(/Android/);
    await expect(ensureLocalNetwork("https://pc.local")).resolves.toBeUndefined();
  });
});
