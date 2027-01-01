"""Android emulator only. Exercise a clean signed APK with no personal data."""
import re
import sys
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = "ru.lucky2356.financeapps"


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=30)


def shell(*args):
    return adb("shell", *args).decode().strip()


def bank_listener_smoke():
    # A clean emulator has not opted into collection. OS access alone must
    # neither create a suggestion nor prevent the listener being unbound.
    listener = PACKAGE + "/.BankListener"

    def wait_binding(expected):
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            services = shell("dumpsys", "activity", "services", PACKAGE)
            bound = any("ServiceRecord{" in line and "BankListener" in line
                        and "* ServiceRecord" in line for line in services.splitlines())
            if bound == expected:
                return
            time.sleep(1)
        raise AssertionError("Unexpected bank service binding")

    try:
        shell("cmd", "notification", "allow_listener", listener)
        wait_binding(True)
        shell("cmd", "notification", "post", "-t", "Bank", "bank-test", "'Покупка 4567 RUB'")
        time.sleep(2)
        wait_for("Quick start", "Быстрый старт")
        tree = adb("exec-out", "cat", "/sdcard/window.xml").decode()
        assert "4567" not in tree, "Unexpected amount on the empty home screen"
    finally:
        shell("cmd", "notification", "disallow_listener", listener)
    wait_binding(False)
    print("Bank listener bound and revoked, no synthetic amount on empty home")


def screenshot(name):
    if shell("getprop", "ro.build.version.sdk") == "37":
        # The API 37 goldfish mapper aborts on screencap DMA readback.
        # Preserve the synthetic accessibility tree without invoking screencap.
        Path("android-smoke-" + name + ".xml").write_bytes(adb("exec-out", "cat", "/sdcard/window.xml"))
        return
    Path("android-smoke-" + name + ".png").write_bytes(adb("exec-out", "screencap", "-p"))


def wait_for(*labels):
    deadline = time.monotonic() + 80
    resumed = False
    seen = []
    while time.monotonic() < deadline:
        time.sleep(2)
        try:
            output = shell("uiautomator", "dump", "/sdcard/window.xml")
            if "/sdcard/window.xml" not in output:
                continue
            root = ET.fromstring(adb("exec-out", "cat", "/sdcard/window.xml"))
        except (ET.ParseError, subprocess.SubprocessError):
            continue
        seen = []
        # Some emulators focus Home after the system permission sheet closes.
        # Resume only a live process once. A crash or missing process must fail.
        if not resumed and any(n.get("package", "").endswith("nexuslauncher") for n in root.iter("node")):
            if not shell("pidof", PACKAGE):
                raise AssertionError("App no longer running")
            resumed = True
            launch()
            continue
        for node in root.iter("node"):
            text = node.get("text") or node.get("content-desc", "")
            if text:
                seen.append(text)
            # Android 15 permission controller may expose only the button label.
            deny = node.get("resource-id", "").endswith(":id/permission_deny_button")
            system = node.get("package", "").endswith(".permissioncontroller")
            if text in ("Got it", "Понятно") or deny or (system and text in ("Don’t allow", "Don't allow", "Не разрешать")):
                a, b, c, d = map(int, re.findall(r"\d+", node.get("bounds")))
                shell("input", "tap", str((a+c)//2), str((b+d)//2))
                break
            if any(label.casefold() in text.casefold() for label in labels):
                return node
    screenshot("failure")
    raise AssertionError((labels, seen[:30]))


def compare_book(before):
    # Check the numeric forecast as well as the profile marker. Loaded amounts
    # arrive asynchronously after the WebView has mounted the dashboard.
    checkpoint = Path("sample-forecast.txt")
    for _ in range(10):
        wait_for("30-day forecast", "Прогноз на 30 дней")
        root = ET.fromstring(adb("exec-out", "cat", "/sdcard/window.xml"))
        texts = [n.get("text") or n.get("content-desc", "") for n in root.iter("node")]
        for i, text in enumerate(texts):
            if text not in ("30-day forecast", "Прогноз на 30 дней"):
                continue
            value = next((v for v in texts[i+1:] if v), "")
            if "₽" not in value or not re.search("[1-9]", value):
                continue
            if before:
                checkpoint.write_text(value, encoding="utf-8")
            elif value != checkpoint.read_text(encoding="utf-8"):
                raise AssertionError("Forecast changed after upgrading the example book")
            print("Synthetic 30-day forecast:", value)
            return
    raise AssertionError("Missing forecast in example book")


def launch():
    subprocess.run(["adb", "shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity"], timeout=60, check=True)


if shell("getprop", "ro.kernel.qemu") != "1" and shell("getprop", "ro.boot.qemu") != "1":
    raise RuntimeError("Only run on an emulator")
mode = sys.argv[1]
if mode == "upgrade":
    launch()
    wait_for("Back to my data", "К своим данным")
    compare_book(False)
    screenshot("upgraded")
    assert PACKAGE in shell("dumpsys", "activity", "top")
    print("Signed upgrade retained the example book")
    sys.exit(0)
if mode != "restart":
    launch()
    start = ("Start from scratch", "Начать с нуля")
    fresh = wait_for(*start)
    screenshot(mode + "-first")
    for attempt in range(3):
        x, y, right, bottom = map(int, re.findall(r"\d+", fresh.get("bounds")))
        shell("input", "tap", str((x + right) // 2), str((y + bottom) // 2))
        time.sleep(8)
        # Permission prompts and configuration changes can consume the initial tap.
        fresh = wait_for("Quick start", "Быстрый старт", *start)
        if not any(label.casefold() in (fresh.get("text", "") + fresh.get("content-desc", "")).casefold() for label in start):
            break
    wait_for("Quick start", "Быстрый старт")
    screenshot(mode + "-home")
    if mode == "clean":
        bank_listener_smoke()
    if mode == "seed":
        button = wait_for("Load example", "Загрузить пример")
        a, b, c, d = map(int, re.findall(r"\d+", button.get("bounds")))
        shell("input", "tap", str((a+c)//2), str((b+d)//2))
        wait_for("Back to my data", "К своим данным")
        compare_book(True)
        screenshot("seeded")
        if shell("getprop", "ro.build.version.sdk") != "37":
            shell("am", "force-stop", PACKAGE)
        sys.exit(0)
    if mode == "clean" and shell("getprop", "ro.build.version.sdk") == "37":
        # The runner restarts the emulator rather than force-stopping the activity.
        sys.exit(0)
    shell("am", "force-stop", PACKAGE)
shell("wm", "size", "720x1600")
shell("wm", "density", "360")
shell("settings", "put", "system", "font_scale", "1.5")
time.sleep(6)
shell("input", "keyevent", "KEYCODE_WAKEUP")
shell("wm", "dismiss-keyguard")
launch()
wait_for("Quick start", "Быстрый старт", "Add an account", "Добавьте счёт")
screenshot("large")
assert PACKAGE in shell("dumpsys", "activity", "top")
print("Signed APK: first run, empty book and restart at 320 dp / 150% passed")
