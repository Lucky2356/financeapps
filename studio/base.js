const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const rub = (n) => Math.round(n).toLocaleString("ru-RU") + " ₽";
const paths = {
  download: "M12 3V16M6 10l6 6 6-6M4 16v5h16v-5",
  right: "M3 12h17M13 5l7 7-7 7",
  left: "M21 12H4M11 5l-7 7 7 7",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  plus: "M4 12h16M12 4v16",
  out: "M4 20 20 4M5 4h15v15",
  close: "M5 5l14 14M19 5 5 19",
  back: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  eye: "M2 12Q12 -3 22 12Q12 27 2 12M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
  pause: "M8 5v14M16 5v14",
  play: "M6 3v18l15-9z",
  check: "M3 12l6 6 12-12",
  sound: "M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14",
};
function icon(name) {
  return (
    '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    paths[name] +
    '"/></svg>'
  );
}
for (let el of $$("i[data-icon]")) el.outerHTML = icon(el.dataset.icon);
const repo = "https://github.com/Lucky2356/financeapps";
const dialog = document.createElement("dialog");
dialog.className = "install";
dialog.setAttribute("aria-label", "Финансовый помощник");
dialog.innerHTML = `<button class="btn cross" aria-label="Закрыть">${icon("close")}</button><h2>Финансовый помощник</h2>
<p>Бесплатно · Стабильная версия <b id="stable">2.9.0</b></p>
<div class="links"><a id="windows">Windows<small>10 и 11 · x64 · EXE</small></a><a id="android">Android<small>Универсальный APK</small></a></div>
<div class="qr"><img src="../media/qr.svg" alt="QR-код основной страницы загрузки"><p>Сканируйте камерой телефона, чтобы открыть страницу загрузки на Android.</p></div>
<details class="screens"><summary>Посмотреть приложение</summary><select aria-label="Экран приложения"><option value="home">Главная</option><option value="transactions">Операции</option><option value="reports">Отчёты</option><option value="investments">Инвестиции</option><option value="desktop">На компьютере</option></select><a target="_blank" rel="noopener"><img class="preview" alt="Главная"></a><p>Демоданные версии 2.16. Нажмите на снимок, чтобы увеличить.</p></details>
<details><summary>Как установить?</summary><p>На ПК откройте скачанный EXE и следуйте подсказкам установщика. На Android откройте APK из загрузок. Если потребуется разрешение, сначала убедитесь, что файл получен с GitHub из Lucky2356/financeapps. После установки разрешение можно отозвать.</p></details>
<div class="fine row"><a href="../../">Основной сайт</a><a href="${repo}/releases">Все версии на GitHub</a></div>`;
document.body.append(dialog);
function downloads(ver, assets) {
  const base =
    repo + "/releases/download/v" + ver + "/financial-assistant_" + ver;
  const urls = {
    windows: base + "_x64-setup.exe",
    android: base + "_universal.apk",
  };
  if (
    assets &&
    !Object.values(urls).every((url) =>
      assets.some((a) => a.browser_download_url === url),
    )
  )
    return;
  $("#stable").textContent = ver;
  for (let [k, u] of Object.entries(urls)) $("#" + k).href = u;
}
downloads("2.9.0");
let refreshed = false;
function install(screen) {
  $(".screens").open = !!screen;
  $(".install select").value = screen || "home";
  preview();
  dialog.showModal();
  dialog.scrollTop = 0;
  if (screen) $(".screens").scrollIntoView({ block: "nearest" });
  if (refreshed) return;
  refreshed = true;
  fetch("https://api.github.com/repos/Lucky2356/financeapps/releases/latest", {
    credentials: "omit",
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((r) => {
      if (
        r &&
        !r.draft &&
        !r.prerelease &&
        /^v\d+\.\d+\.\d+$/.test(r.tag_name) &&
        Array.isArray(r.assets)
      )
        downloads(r.tag_name.slice(1), r.assets);
    })
    .catch(() => {});
}
for (let link of $$('a[href="../"]')) link.title = "Все варианты";
function preview() {
  const s = $(".install select");
  $(".preview").alt = s.selectedOptions[0].text;
  $(".preview").src = $(".screens a").href = "../../assets/" + s.value + ".png";
}
$(".install select").onchange = preview;
$(".cross").onclick = () => dialog.close();
dialog.onclick = (e) => {
  const r = dialog.getBoundingClientRect();
  if (
    e.target === dialog &&
    (e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom)
  )
    dialog.close();
};
for (let b of $$("[data-install]"))
  b.onclick = () => install(b.dataset.install);
