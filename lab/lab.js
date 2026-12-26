"use strict";
const $ = (q) => document.querySelector(q);
const $$ = (q) => document.querySelectorAll(q);
const isProduct = document.documentElement.hasAttribute("data-product");
const design = document.documentElement.dataset.design;
if (!isProduct) {
  $('[data-mode="' + design + '"]').setAttribute("aria-current", "page");
  const demo = $(".ticket");
  function count() {
    const costs = Array.from(demo.querySelectorAll(":checked"), (el) =>
      Number(el.value),
    );
    demo.querySelector("output").value =
      (3000 - costs.reduce((sum, n) => sum + n, 0)).toLocaleString("ru-RU") +
      " ₽";
  }
  demo.addEventListener("change", count);
  window.addEventListener("pageshow", count);
}
const dialog = $("dialog");
for (const el of $$(".zoom"))
  el.addEventListener("click", (e) => {
    if (!dialog.showModal || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    $("#full").src = el.href;
    $("#full").alt = el.querySelector("img").alt;
    dialog.showModal();
  });
dialog?.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});
for (const el of $$("[data-view]"))
  el.addEventListener("click", () => {
    for (const item of $$("[data-view]"))
      item.setAttribute("aria-pressed", String(item === el));
    const img = $("#selected img");
    img.src = $("#selected").href =
      (isProduct ? "assets/v2181/" : "../assets/") + el.dataset.view + ".png";
    img.alt = el.querySelector("strong").textContent;
  });
// The static page is usable without the API. Only promote a stable release
// when both installer URLs match this project's versioned asset convention.
const repo = "Lucky2356/financeapps";
const releases = "https://github.com/" + repo + "/releases";
async function refreshDownloads() {
  const response = await fetch(
    "https://api.github.com/repos/" + repo + "/releases/latest",
    {
      credentials: "omit",
      referrerPolicy: "no-referrer",
    },
  );
  if (!response.ok) return;
  const release = await response.json();
  if (
    release.draft ||
    release.prerelease ||
    !/^v\d+\.\d+\.\d+$/.test(release.tag_name)
  )
    return;
  const version = release.tag_name.slice(1);
  // A stale API response must not roll the published links and checksums back.
  if (isProduct) {
    const current = $("#version").textContent.trim().split(".").map(Number);
    const incoming = version.split(".").map(Number);
    const diff = incoming.findIndex((v, i) => v !== current[i]);
    if (diff >= 0 && incoming[diff] < current[diff]) return;
  }
  const base =
    releases +
    "/download/" +
    release.tag_name +
    "/financial-assistant_" +
    version;
  const urls = {
    windows: base + "_x64-setup.exe",
    android: base + "_universal.apk",
  };
  if (
    !Object.values(urls).every((url) =>
      release.assets.some((a) => a.browser_download_url === url),
    )
  )
    return;
  for (const [platform, url] of Object.entries(urls))
    for (const link of $$(
      "#" + platform + ", [data-platform=" + platform + "]",
    ))
      link.href = url;
  for (const label of $$("#version, [data-stable]"))
    label.textContent = version;
  if (isProduct) {
    for (const node of $$("[data-digest]")) {
      const asset = release.assets.find(
        (a) => a.browser_download_url === urls[node.dataset.digest],
      );
      if (/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) {
        node.textContent = asset.digest.slice(7);
      } else if (node.dataset.version !== version) {
        node.textContent = "Проверьте на GitHub";
      }
    }
    for (const node of $$("[data-release]"))
      node.href = releases + "/tag/" + release.tag_name;
    return;
  }
  const beta = document.getElementById("beta-number").textContent;
  const parts = version.split(".").map(Number);
  const test = beta.split(".").map(Number);
  const changed = parts.findIndex((v, i) => v !== test[i]);
  if (changed === -1 || parts[changed] > test[changed])
    document.querySelector(".test").hidden = true;
}
refreshDownloads().catch(() => {
  // Repository unavailable or rate-limited. Retain the checked static links.
});
if ($("#selected")) {
  const screens = Array.from($$("[data-view]"));
  for (const [i, arrow] of $$(".pager button").entries())
    arrow.addEventListener("click", () => {
      const active = screens.indexOf($('.views [aria-pressed="true"]'));
      screens[
        (active + (i ? 1 : -1) + screens.length) % screens.length
      ].click();
    });
  function screenMode() {
    for (const screen of screens)
      screen.tabIndex = window.innerWidth <= 800 ? -1 : 0;
  }
  window.addEventListener("resize", screenMode);
  screenMode();
}
