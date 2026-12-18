const find = (s) => document.querySelector(s);
const header = find("header");
const menu = find(".menu");
function toggleMenu(open) {
  header.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}
menu.onclick = () => toggleMenu(!header.classList.contains("open"));
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target)) toggleMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && header.classList.contains("open")) {
    toggleMenu(false);
    menu.focus();
  }
});
const zoom = find("dialog");
document.querySelectorAll(".shot").forEach(
  (el) =>
    (el.onclick = (e) => {
      if (!zoom.showModal || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      zoom.querySelector("img").src = el.href;
      zoom.querySelector("img").alt = el.querySelector("img").alt;
      zoom.showModal();
    }),
);
zoom.onclick = () => zoom.close();
async function stable() {
  const repo = "Lucky2356/financeapps";
  const r = await fetch(
    "https://api.github.com/repos/" + repo + "/releases/latest",
    { credentials: "omit" },
  );
  if (!r.ok) return;
  const release = await r.json();
  if (
    release.draft ||
    release.prerelease ||
    !/^v\d+\.\d+\.\d+$/.test(release.tag_name)
  )
    return;
  const version = release.tag_name.slice(1);
  const base =
    "https://github.com/" +
    repo +
    "/releases/download/v" +
    version +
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
  find("#version").textContent = version;
  for (const [platform, url] of Object.entries(urls))
    find("#" + platform).href = url;
}
stable().catch(() => {}); // Offline or rate limited. The checked-in stable URLs still work.

const motion = find(".motion");
let paused = false;
function updateMotion() {
  const label = paused ? "Включить анимацию" : "Приостановить анимацию";
  motion.setAttribute("aria-label", label);
  motion.title = label;
  motion
    .querySelector("path")
    .setAttribute("d", paused ? "M6 4v16l13-8z" : "M8 5v14M16 5v14");
  document.body.classList.toggle("paused", paused);
}
motion.onclick = () => {
  paused = !paused;
  updateMotion();
};
updateMotion();
