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
const phone = find(".showcase");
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
  refreshScene();
}
motion.onclick = () => {
  paused = !paused;
  syncMotion();
};
reduced.addEventListener("change", syncMotion);
// Motion starts after setting up the poster.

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
  phone.href = "../../assets/" + src + ".png";
  updateTexture(src);
  screen.alt = title;
  find("#num").textContent = String(current + 1).padStart(2, "0");
  find("#name").textContent = title;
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
  updateGoal();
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

// A single extra deposit uses today's unspent amount, not the daily limit.
function updateGoal() {
  const extra = Math.max(0, plan - initial - spent());
  const opt = find("#use-rest");
  opt.disabled = !extra;
  if (!extra) opt.checked = false;
  find("#option").textContent = extra
    ? "Добавить остаток дня · " + money(extra)
    : "Сегодня свободных денег нет";
  const month = Number(find("#save").value) * 100;
  const needed = 7200000 - (opt.checked ? extra : 0);
  const left = Math.ceil(needed / month);
  find("#part").value = money(month);
  find("#months").value = left + " мес.";
  find("#shortfall").textContent = "Осталось накопить " + money(needed) + ".";
}
find("#save").oninput = updateGoal;
find("#use-rest").onchange = updateGoal;
render();

const tabs = document.querySelectorAll(".options button");
for (const tab of tabs)
  tab.onclick = () => {
    for (const b of tabs) {
      find("#" + b.getAttribute("aria-controls")).hidden = b !== tab;
      b.setAttribute("aria-pressed", b === tab);
    }
  };
function connect(selector, fn) {
  const input = find(selector);
  input.oninput = () => fn(Number(input.value));
  input.oninput();
}
connect("#pay", (n) => {
  const count = Math.ceil(120000 / n);
  find("#payment").value = money(n * 100);
  const unit =
    count % 10 === 1 && count !== 11
      ? "платёж"
      : count % 10 >= 2 && count % 10 <= 4 && !(count >= 12 && count <= 14)
        ? "платежа"
        : "платежей";
  find("#count").textContent = count + " " + unit;
  find("#finalpay").textContent =
    "Последний — " + money((120000 - (count - 1) * n) * 100);
  find(".rings").style.setProperty("--arc", (count / 24) * 78 + "%");
});
const fxButtons = document.querySelectorAll(".switch button");
let unit = "USD";
for (const b of fxButtons)
  b.onclick = () => {
    unit = b.textContent;
    for (const el of fxButtons) el.setAttribute("aria-pressed", b === el);
    find("#rate").value = unit === "USD" ? 90 : 100;
    find("#rate").oninput();
  };
connect("#rate", (n) => {
  find("#quote").value = "1 " + unit + " = " + money(n * 100);
  find("#converted").value =
    "+" + currency.format(Math.round(4500000 / n) / 100) + " " + unit;
});
connect("#price", (n) => {
  find("#unit").value = money(n * 100);
  find("#value").value = money(n * 5000);
  find("#gain").textContent =
    (n > 1000 ? "+" : "") +
    money((n - 1000) * 5000) +
    " · " +
    currency.format((n - 1000) / 10) +
    " %";
  find(".comparison i+i").style.width = n / 16 + "%";
});
// Demonstration amounts are in thousands of roubles.
const flows = [
  [110, 98],
  [110, 89],
  [130, 97],
  [110, 102],
  [145, 100],
  [120, 97],
  [115, 90],
  [125, 113],
  [132, 115],
  [115, 94],
  [144, 98],
  [160, 125],
];
const months =
  "Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь".split(
    " ",
  );
function report(index) {
  const [a, b] =
    index === -1
      ? flows.reduce(([x, y], [i, o]) => [x + i, y + o], [0, 0])
      : flows[index];
  find("#period").textContent = months[index] || "За год";
  find("#plus").textContent = money(a * 100000);
  find("#minus").textContent = money(b * 100000);
  find("#net").textContent = money((a - b) * 100000);
  [...find(".bars").children].forEach((el, k) =>
    el.setAttribute("aria-pressed", k === index),
  );
}
flows.forEach(([a, b], k) => {
  const button = document.createElement("button"),
    bar = document.createElement("i");
  bar.style.height = (a - b) * 1.6 + "%";
  button.append(bar, String(k + 1).padStart(2, "0"));
  button.title = months[k] + " · " + money((a - b) * 100000);
  button.setAttribute("aria-label", button.title);
  button.onclick = () => report(k);
  find(".bars").append(button);
});
find("#whole").onclick = () => report(-1);
report(-1);

const canvas = find("#model"),
  theme = find("#theme");
let renderer,
  busy = false,
  visible = false,
  raf = 0,
  stamp = 0,
  elapsed = 0;
let mx = 0,
  my = 0,
  tx = 0,
  ty = 0,
  scroll = 0,
  travel = 0,
  slowFrames = 0,
  onDemand = false,
  settle;
const day = () => document.documentElement.dataset.theme === "light";
function colors() {
  const next = day() ? "Тёмная тема" : "Светлая тема";
  theme.setAttribute("aria-label", next);
  theme.title = next;
  find('meta[name="theme-color"]').content = day() ? "#f8f7f4" : "#08090f";
}
colors();
theme.onclick = () => {
  const mode = day() ? "dark" : "light";
  document.documentElement.dataset.theme = mode;
  try {
    localStorage.setItem("vector-theme", mode);
  } catch {}
  colors();
  if (renderer) paint();
};
function paint() {
  renderer.draw(mx, my, travel, elapsed, day());
  canvas.hidden = false;
  phone.classList.add("ready");
}
let revision = 0;
async function updateTexture(name) {
  const ticket = ++revision;
  if (!renderer) {
    find("#screen").src = name + ".webp";
    return;
  }
  const img = new Image();
  img.src = phone.href;
  try {
    await img.decode();
    if (ticket !== revision || !renderer) return;
    renderer.image(img);
    paint();
  } catch {
    fallback();
  }
}
function fallback() {
  ++revision;
  cancelAnimationFrame(raf);
  raf = 0;
  renderer = null;
  canvas.hidden = true;
  phone.classList.remove("ready");
  find("#screen").src = screens[current][0] + ".webp";
}
canvas.addEventListener("webglcontextlost", fallback);
function step(t) {
  raf = 0;
  if (!renderer || !visible || !active || zoom.open || document.hidden) return;
  const dt = t - stamp;
  if (dt < 30) {
    raf = requestAnimationFrame(step);
    return;
  }
  // Revert to pre-rendered geometry if the GPU can't sustain interactive motion.
  slowFrames =
    dt > 63 && dt < 500 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
  if (slowFrames >= 3) {
    onDemand = true;
    return;
  }
  stamp = t;
  elapsed += Math.min(0.06, dt / 1000);
  const smooth = 1 - Math.exp(-dt / 150);
  mx += (tx - mx) * smooth;
  my += (ty - my) * smooth;
  travel += (scroll - travel) * smooth;
  paint();
  raf = requestAnimationFrame(step);
}
async function refreshScene() {
  if (!visible || !active || zoom.open || document.hidden) {
    cancelAnimationFrame(raf);
    raf = 0;
    return;
  }
  if (!renderer && !busy) {
    busy = true;
    try {
      const { studio } = await import("./scene.js");
      const width = phone.getBoundingClientRect().width;
      canvas.width = canvas.height = Math.round(
        Math.min(1280, width * Math.min(2, devicePixelRatio) * 1.18),
      );
      renderer = studio(canvas);
      if (!renderer) return;
      await updateTexture(screens[current][0]);
    } catch {
      fallback();
      return;
    }
  }
  if (
    renderer &&
    !onDemand &&
    !raf &&
    active &&
    visible &&
    !document.hidden &&
    !zoom.open
  ) {
    stamp = performance.now();
    raf = requestAnimationFrame(step);
  }
}
// Software rasterizers draw a single new pose once the mouse settles.
function poseAfterInput() {
  if (!onDemand) return;
  clearTimeout(settle);
  settle = setTimeout(() => {
    if (!visible || !renderer || !active || zoom.open || document.hidden)
      return;
    mx = tx;
    my = ty;
    paint();
  }, 90);
}
phone.addEventListener("pointermove", (e) => {
  if (!active || !fine.matches || e.pointerType !== "mouse") return;
  tx = Math.max(-1, Math.min(1, (2 * e.offsetX) / phone.clientWidth - 1));
  ty = Math.max(-1, Math.min(1, (2 * e.offsetY) / phone.clientHeight - 1));
  poseAfterInput();
});
phone.onpointerleave = () => {
  tx = ty = 0;
  poseAfterInput();
};
window.addEventListener(
  "scroll",
  () => {
    if (visible) scroll = Math.min(1, window.scrollY / innerHeight);
  },
  { passive: true },
);
document.addEventListener("visibilitychange", refreshScene);
zoom.addEventListener("close", refreshScene);
syncMotion();
if ("IntersectionObserver" in window) {
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    scroll = Math.min(1, window.scrollY / innerHeight);
    refreshScene();
  }).observe(hero);
}
