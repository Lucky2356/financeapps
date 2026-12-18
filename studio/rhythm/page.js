const find = (s) => document.querySelector(s);
const header = find("header");
const menu = find("#menu");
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
document.querySelectorAll(".zoom").forEach(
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
    !Array.isArray(release?.assets) ||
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

const platform = navigator.userAgentData?.platform || navigator.userAgent;
const android = /android/i.test(platform);
if (android || /windows/i.test(platform)) {
  const preferred = find(android ? "#android" : "#windows");
  preferred.classList.add("recommended");
  preferred.parentElement.prepend(preferred);
  find("#platform").textContent = android
    ? "Для Android подойдёт универсальный APK."
    : "Для Windows 10 и 11 подойдёт установщик EXE для x64.";
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const fine = matchMedia("(hover: hover) and (pointer: fine)");
const motion = find("#motion");
const phone = find(".stage .phone");
const hero = find("#top");
const light =
  navigator.connection?.saveData ||
  navigator.deviceMemory <= 2 ||
  navigator.hardwareConcurrency <= 2;
let paused = Boolean(light);
let active;
function syncMotion() {
  active = !paused && !reduced.matches;
  document.body.classList.toggle("live", active);
  const title = active ? "Отключить анимацию" : "Включить анимацию";
  motion.title = title;
  motion.setAttribute("aria-label", title);
  motion
    .querySelector("path")
    .setAttribute("d", active ? "M8 5v14M16 5v14" : "M6 4v16l13-8Z");
  phone.style.removeProperty("transform");
}
motion.onclick = () => {
  paused = !paused;
  syncMotion();
};
reduced.addEventListener("change", syncMotion);
syncMotion();

// Change the target angle on pointer input only. CSS handles interpolation.
hero.addEventListener("pointermove", (e) => {
  if (!active || !fine.matches || e.pointerType !== "mouse") return;
  const x = e.clientX / innerWidth - 0.5;
  const y = e.clientY / innerHeight - 0.5;
  phone.style.transform =
    "rotateZ(" +
    (11 - 5 * x) +
    "deg) rotateY(" +
    (-17 + 22 * x) +
    "deg) rotateX(" +
    (7 - 15 * y) +
    "deg)";
});
hero.addEventListener("pointerleave", () =>
  phone.style.removeProperty("transform"),
);

const screens = [
  ["home", "Главная"],
  ["transactions", "Операции"],
  ["reports", "Отчёты"],
  ["investments", "Инвестиции"],
];
let current = 0;
function cycle(step) {
  current = (current + step + screens.length) % screens.length;
  const [src, title] = screens[current];
  const screen = find("#screen");
  phone.href = screen.src = "../../assets/" + src + ".png";
  screen.alt = title;
  find("#num").textContent = String(current + 1).padStart(2, "0");
  find("#name").textContent = title;
  if (active)
    screen.animate([{ opacity: 0.3 }, { opacity: 1 }], {
      duration: 280,
      easing: "ease-out",
    });
}
find(".prev").onclick = () => cycle(-1);
find(".next").onclick = () => cycle(1);
find(".slides").onkeydown = (e) => {
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    cycle(e.key === "ArrowLeft" ? -1 : 1);
  }
};
let startX;
phone.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") startX = e.clientX;
});
phone.addEventListener("pointercancel", () => {
  startX = undefined;
});
phone.addEventListener("pointerup", (e) => {
  if (startX === undefined) return;
  const dx = e.clientX - startX;
  startX = undefined;
  if (Math.abs(dx) > 40) {
    cycle(dx > 0 ? -1 : 1);
    const skip = (ev) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    phone.addEventListener("click", skip, { capture: true, once: true });
    setTimeout(() => phone.removeEventListener("click", skip, true), 400);
  }
});

// Amounts and the plotted running totals are integer kopecks, local to this tab.
const plan = 1697100;
const opening = 56750000;
const initial = 930000;
const purchases = [];
const amount = find("#sum");
const message = find("#error");
const currency = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const money = (k) => currency.format(k / 100) + " ₽";
const spent = () => purchases.reduce((a, b) => a + b, 0);
function parse(text) {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(
    text.trim().replace(/[ \u00a0\u202f]/g, ""),
  );
  if (!match) return 0;
  const k = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(k) ? k : 0;
}
function plot(total) {
  const values = [0, 68000, 124000, 362000, 439000, 515000, initial];
  for (const n of purchases) values.push(values.at(-1) + n);
  const ceiling = Math.max(plan, total);
  const points = values.map((n, i) => [
    6 + (428 * i) / (values.length - 1),
    130 - (115 * n) / ceiling,
  ]);
  let path = "M" + points[0];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i],
      [prevX, prevY] = points[i - 1];
    const mid = (prevX + x) / 2;
    path += " C" + mid + " " + prevY + " " + mid + " " + y + " " + x + " " + y;
  }
  find("#line").setAttribute("d", path);
  find("#area").setAttribute("d", path + " V142 H6 Z");
  find("#point").setAttribute("cx", 434);
  find("#point").setAttribute("cy", points.at(-1)[1]);
  find(".chart").setAttribute(
    "aria-label",
    "Расходы за сегодня нарастающим итогом до " + money(total),
  );
}
let frame;
let shown = plan - initial;
function drawBudget(value) {
  cancelAnimationFrame(frame);
  const from = shown;
  const t0 = performance.now();
  function tick(t) {
    const progress =
      active && from !== value ? Math.min(1, Math.max(0, (t - t0) / 340)) : 1;
    shown = Math.round(value + (from - value) * (1 - progress) ** 3);
    find("#budget").textContent = money(Math.abs(shown));
    find("#budget").classList.toggle("over", shown < 0);
    find("#remaining").textContent =
      shown < 0 ? "Сверх плана" : "Осталось на сегодня";
    if (progress < 1) frame = requestAnimationFrame(tick);
  }
  tick(t0);
}
function clearError() {
  message.textContent = "";
  amount.removeAttribute("aria-invalid");
}
function render() {
  const extra = spent(),
    total = initial + extra,
    rest = plan - total;
  drawBudget(rest);
  plot(total);
  find("#balance").textContent = money(opening - extra);
  find("#total").textContent = money(total);
  find("#last").textContent = purchases.length
    ? "Последняя трата −" + money(purchases.at(-1))
    : "Учебные данные";
  find("#reset").disabled = find("#undo").disabled = !purchases.length;
  find("#status").textContent =
    (rest < 0 ? "Сверх плана " : "Осталось на сегодня ") +
    money(Math.abs(rest)) +
    ". Баланс " +
    money(opening - extra);
  clearError();
}
find("form").onsubmit = (e) => {
  e.preventDefault();
  const k = parse(amount.value);
  const available = opening - spent();
  if (!k || k > available) {
    message.textContent = !k
      ? "Введите положительную сумму с точностью до копейки."
      : available
        ? "На счетах осталось " + money(available) + "."
        : "Баланс исчерпан. Отмените трату или сбросьте демо.";
    amount.setAttribute("aria-invalid", "true");
    amount.focus();
    return;
  }
  purchases.push(k);
  render();
  amount.blur();
};
amount.oninput = clearError;
for (const item of document.querySelectorAll(".examples button")) {
  item.onclick = () => {
    amount.value = item.value;
    clearError();
    amount.focus();
    amount.select();
  };
}
find("#undo").onclick = () => {
  purchases.pop();
  render();
};
find("#reset").onclick = () => {
  purchases.length = 0;
  amount.value = "350";
  render();
};
render();
