"""Android emulator only. Exercise a clean signed APK with no personal data."""
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = "ru.lucky2356.financeapps"


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=30)


def shell(*args):
    return adb("shell", *args).decode().strip()


def screenshot(name):
    Path("android-smoke-" + name + ".png").write_bytes(adb("exec-out", "screencap", "-p"))


def wait_for(*labels):
    deadline = time.monotonic() + 80
    seen = []
    while time.monotonic() < deadline:
        time.sleep(2)
        try:
            shell("uiautomator", "dump", "/sdcard/window.xml")
            root = ET.fromstring(adb("exec-out", "cat", "/sdcard/window.xml"))
        except (ET.ParseError, subprocess.SubprocessError):
            continue
        seen = []
        for node in root.iter("node"):
            text = node.get("text") or node.get("content-desc", "")
            if text:
                seen.append(text)
            # Android 15 permission controller may expose only the button label.
            deny = node.get("resource-id", "").endswith(":id/permission_deny_button")
            system = node.get("package", "").endswith(".permissioncontroller")
            if deny or (system and text in ("Don’t allow", "Don't allow", "Не разрешать")):
                a, b, c, d = map(int, re.findall(r"\d+", node.get("bounds")))
                shell("input", "tap", str((a+c)//2), str((b+d)//2))
                break
            if any(label.casefold() in text.casefold() for label in labels):
                return node
    screenshot("failure")
    raise AssertionError((labels, seen[:30]))


def launch():
    shell("am", "start", "-W", "-n", PACKAGE + "/.MainActivity")


if shell("getprop", "ro.kernel.qemu") != "1" and shell("getprop", "ro.boot.qemu") != "1":
    raise RuntimeError("Only run on an emulator")
launch()
fresh = wait_for("Start from scratch", "Начать с нуля")
screenshot("first")
x, y, right, bottom = map(int, re.findall(r"\d+", fresh.get("bounds")))
shell("input", "tap", str((x + right) // 2), str((y + bottom) // 2))
wait_for("Quick start", "Быстрый старт")
screenshot("home")
shell("am", "force-stop", PACKAGE)
shell("wm", "size", "720x1600")
shell("wm", "density", "360")
shell("settings", "put", "system", "font_scale", "1.5")
launch()
wait_for("Quick start", "Быстрый старт", "Add an account", "Добавьте счёт")
screenshot("large")
assert PACKAGE in shell("dumpsys", "activity", "top")
print("Signed APK: first run, empty book and restart at 320 dp / 150% passed")
