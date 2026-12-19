"use strict";
{
  const file = document.getElementById("file");
  const result = document.getElementById("result");
  function report(text, state = "") {
    result.textContent = text;
    result.dataset.state = state;
  }
  if (window.crypto?.subtle) {
    document.getElementById("picker").hidden = false;
    report("Выберите скачанный установщик. Проверка пройдёт в браузере.");
  }
  let request = 0;
  file.addEventListener("change", async () => {
    const candidate = file.files[0];
    const ticket = ++request;
    if (!candidate) return;
    file.value = "";
    const kind = /\.apk$/i.test(candidate.name)
      ? "android"
      : /\.exe$/i.test(candidate.name)
        ? "windows"
        : null;
    if (!kind || !candidate.size || candidate.size > 100 * 1024 * 1024) {
      report(
        "Нужен установщик APK или EXE до 100 МБ. Для других файлов проверьте сумму вручную.",
        "error",
      );
      return;
    }
    report("Идёт проверка…");
    try {
      const bytes = await crypto.subtle.digest(
        "SHA-256",
        await candidate.arrayBuffer(),
      );
      if (ticket !== request) return;
      const actual = Array.from(new Uint8Array(bytes), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const expected = document
        .querySelector('[data-digest="' + kind + '"]')
        .textContent.trim();
      const version = document.getElementById("version").textContent;
      if (!/^[a-f0-9]{64}$/i.test(expected)) {
        report("Контрольная сумма недоступна. Сверьте её на GitHub.", "error");
        return;
      }
      if (actual === expected.toLowerCase()) {
        report(
          "SHA-256 совпадает. Это установщик " +
            version +
            " для " +
            (kind === "android" ? "Android" : "Windows") +
            ".",
          "success",
        );
      } else {
        report(
          "SHA-256 не совпадает с версией " +
            version +
            ". Не запускайте файл. Проверьте версию и загрузите установщик с GitHub повторно.",
          "error",
        );
      }
    } catch {
      if (ticket === request)
        report(
          "Браузер не смог проверить файл. Сравните контрольную сумму вручную.",
          "error",
        );
    }
  });
}
