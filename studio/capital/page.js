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
let paused = false,
  request = 0;
const still = matchMedia("(prefers-reduced-motion:reduce)");
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const desktop = find("#monitor");
const anchor = find(".anchor");
const chapters = [...document.querySelectorAll(".chapter")];
const pair = find(".pair");
const draw = createRibbons(find("#ribbons"));
let pending = false,
  live = 0,
  last = 0,
  scene;
function progress(el) {
  const r = el.getBoundingClientRect();
  return (
    (r.top + r.height * 0.5 - innerHeight * 0.54) /
    Math.max(innerHeight, r.height)
  );
}
function position() {
  document.body.classList.toggle("scrolled", scrollY > 35);
  const width = innerWidth,
    height = innerHeight;
  const at = chapters.map(progress);
  const finish = progress(pair);
  // A single, continuous scroll coordinate links the opening chart, each
  // chapter and the final device shot. No wheel events or forced snapping.
  const fade = smooth((scrollY / height - 0.1) * 1.25);
  desktop.style.setProperty("--t", paused ? 0 : fade);
  find("#overview").style.setProperty("--t", fade);
  chapters.forEach((section, i) => {
    const dy = paused ? 0 : Math.max(-1, Math.min(1, at[i]));
    section.style.setProperty("--travel", dy);
    section.style.setProperty("--rise", smooth((Math.abs(dy) - 0.12) / 0.51));
  });
  pair.style.setProperty("--travel", paused ? 0 : clamp(finish));
  const edge = anchor.getBoundingClientRect();
  const shift = at.map((p) => smooth(1 - Math.abs(p)));
  scene = {
    x: edge.left / width,
    y: edge.top / height,
    fade,
    side: width <= 800 ? 0 : shift[0] - shift[1] + shift[2],
    low: smooth((0.5 - finish) * 1.4),
    end: smooth((-finish - 0.32) * 1.6),
    scroll: scrollY / height,
  };
  pending = false;
  draw(scene, still.matches ? 0 : live);
}
function schedule() {
  if (!pending) {
    pending = true;
    requestAnimationFrame(position);
  }
}
function loop(t) {
  if (still.matches || paused) return;
  if (t - last >= (innerWidth <= 800 ? 40 : 32)) {
    live += Math.min(0.08, (t - last) / 1000);
    last = t;
    if (scene && !pending && !zoom.open && scene.end < 1) draw(scene, live);
  }
  request = requestAnimationFrame(loop);
}
window.addEventListener("scroll", schedule, { passive: true });
window.addEventListener("resize", schedule);
window.addEventListener("load", schedule);
document.fonts.ready.then(schedule);
function updateMotion() {
  cancelAnimationFrame(request);
  const label = paused ? "Включить анимацию" : "Приостановить анимацию";
  motion.setAttribute("aria-label", label);
  motion.title = label;
  motion
    .querySelector("path")
    .setAttribute("d", paused ? "M6 4v16l13-8z" : "M8 5v14M16 5v14");
  document.body.classList.toggle("paused", paused);
  position();
  if (!still.matches && !paused) request = requestAnimationFrame(loop);
}
motion.onclick = () => {
  paused = !paused;
  updateMotion();
};
still.addEventListener("change", updateMotion);
updateMotion();
