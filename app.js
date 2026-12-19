"use strict";

const zoom = document.querySelector("dialog");
const shot = document.querySelector("#selected");
const switchers = document.querySelectorAll("[data-view]");
for (const button of switchers) {
  button.addEventListener("click", () => {
    const src = "../assets/" + button.dataset.view + ".png";
    shot.href = src;
    const image = shot.querySelector("img");
    image.src = src;
    image.alt = button.querySelector("strong").textContent;
    for (const other of switchers) other.setAttribute("aria-pressed", String(other === button));
  });
}
for (const anchor of document.querySelectorAll(".shot")) {
  anchor.addEventListener("click", (event) => {
    if (!zoom.showModal || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const image = document.querySelector("#zoom");
    image.alt = anchor.querySelector("img").alt;
    image.src = anchor.href;
    zoom.showModal();
  });
}
zoom.addEventListener("click", () => zoom.close());

// The static page is usable without the API. Only promote a stable release
// when both installer URLs match this project's versioned asset convention.
const repo = "Lucky2356/financeapps";
const releases = "https://github.com/" + repo + "/releases";
async function refreshDownloads() {
  const response = await fetch("https://api.github.com/repos/" + repo + "/releases/latest", {
    credentials: "omit",
    referrerPolicy: "no-referrer"
  });
  if (!response.ok) return;
  const release = await response.json();
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) return;
  const version = release.tag_name.slice(1);
  const base = releases + "/download/" + release.tag_name + "/financial-assistant_" + version;
  const urls = { windows: base + "_x64-setup.exe", android: base + "_universal.apk" };
  if (
    !Object.values(urls).every((url) => release.assets.some((a) => a.browser_download_url === url))
  )
    return;
  for (const [platform, url] of Object.entries(urls)) document.getElementById(platform).href = url;
  document.getElementById("version").textContent = version;
  const beta = document.getElementById("beta-number").textContent;
  const parts = version.split(".").map(Number);
  const test = beta.split(".").map(Number);
  const changed = parts.findIndex((v, i) => v !== test[i]);
  if (changed === -1 || parts[changed] > test[changed])
    document.querySelector(".beta").hidden = true;
}
refreshDownloads().catch(() => {
  // Repository unavailable or rate-limited. Retain the checked static links.
});
