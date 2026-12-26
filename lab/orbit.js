"use strict";
if (document.documentElement.dataset.design === "orbit") {
  // Unpack before lab.js connects the common screenshot viewer and release links.
  for (const slot of document.querySelectorAll("template[data-orbit]")) {
    slot.replaceWith(slot.content);
  }
  const find = (s) => document.querySelector(s);
  const product = document.documentElement.hasAttribute("data-product");
  const shots = product ? "assets/v2181/" : "../assets/";
  if (!product) find(".hero").append(find(".switch"));
  const root = document.documentElement,
    theme = find("#theme"),
    motion = find("#motion");
  function themeLabel() {
    const next =
      root.dataset.theme === "light" ? "Тёмная тема" : "Светлая тема";
    theme.title = next;
    theme.setAttribute("aria-label", next);
  }
  themeLabel();
  theme.onclick = () => {
    root.dataset.theme = root.dataset.theme === "light" ? "dark" : "light";
    try {
      localStorage.setItem("orbit-theme", root.dataset.theme);
    } catch {}
    themeLabel();
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let paused = root.classList.contains("still"),
    active;
  function motionLabel() {
    active = !reduced.matches && !paused;
    root.classList.toggle("still", !active);
    const next = active ? "Отключить анимацию" : "Включить анимацию";
    if (product && !active) {
      for (const effect of document.getAnimations()) {
        if (effect.id === "feedback") effect.cancel();
      }
    }
    motion.title = next;
    motion.setAttribute("aria-label", next);
    motion
      .querySelector("path")
      .setAttribute("d", active ? "M8 5v14M16 5v14" : "M6 4v16l13-8Z");
  }
  motion.onclick = () => {
    paused = !paused;
    if (product) {
      try {
        localStorage.setItem("orbit-motion", paused ? "off" : "on");
      } catch {}
    }
    motionLabel();
  };
  reduced.addEventListener("change", motionLabel);
  motionLabel();
  function feedback(el, frames, duration = 360) {
    if (!active || !el?.animate) return;
    for (const effect of el.getAnimations())
      if (effect.id === "feedback") effect.cancel();
    el.animate(frames, { id: "feedback", duration, easing: "ease-out" });
  }
  const menu = find("#menu"),
    header = find("header");
  if (!product) {
    find("footer").prepend(find(".git"));
    find('footer a[href="#start"]').textContent = "↑ Наверх";
    find(".help>h2").remove();
    find(".meta").textContent = "Бесплатно · Загрузка с GitHub";
  }
  const nav = [...header.querySelectorAll("nav a"), find(".get-link")];
  const sections = nav.map((a) => find(a.hash));
  let queued = false,
    current = -1;
  function highlight() {
    queued = false;
    const marker = Math.min(220, innerHeight * 0.32);
    let selected = -1;
    sections.forEach((section, i) => {
      if (section.getBoundingClientRect().top <= marker) selected = i;
    });
    if (innerHeight + scrollY >= root.scrollHeight - 2)
      selected = sections.length - 1;
    header.classList.toggle("pinned", scrollY > 18);
    if (current === selected) return;
    nav[current]?.removeAttribute("aria-current");
    nav[selected]?.setAttribute("aria-current", "location");
    current = selected;
  }
  function schedule() {
    if (!queued) {
      queued = true;
      requestAnimationFrame(highlight);
    }
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  new ResizeObserver(schedule).observe(document.body);
  highlight();
  header.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !header.contains(e.relatedTarget)) toggle(false);
  });

  function toggle(open) {
    menu.setAttribute("aria-expanded", String(open));
    header.classList.toggle("open", open);
    menu
      .querySelector("path")
      .setAttribute("d", open ? "M5 5l14 14M5 19 19 5" : "M2 8h20M2 16h20");
    menu.setAttribute("aria-label", open ? "Закрыть меню" : "Меню");
  }
  matchMedia("(max-width: 990px)").addEventListener("change", () =>
    toggle(false),
  );
  menu.onclick = () => {
    const open = menu.getAttribute("aria-expanded") !== "true";
    toggle(open);
    if (open) find("#sections a").focus({ preventScroll: true });
  };
  document.addEventListener("click", (e) => {
    if (header.classList.contains("open") && !menu.contains(e.target))
      toggle(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
      toggle(false);
      menu.focus();
    }
  });
  const platform = navigator.userAgentData?.platform || navigator.userAgent;
  if (/Android|Windows/i.test(platform)) {
    const android = /Android/i.test(platform);
    const link = find(
      android ? '[data-platform="android"]' : '[data-platform="windows"]',
    );
    link.parentElement.prepend(link);
    if (android) find(".pitch .actions").prepend(find("#android"));
    find("#platform").textContent = android
      ? "Для Android подойдёт универсальный APK."
      : "Для Windows 10 и 11 подойдёт установщик EXE для x64.";
  }
  for (const a of document.querySelectorAll(".cta")) {
    const apk = (a.dataset.platform || a.id) === "android";
    a.querySelector("small").textContent = apk ? "Скачать APK" : "Скачать EXE";
    a.title = apk ? "Android · универсальный APK" : "Windows 10 и 11 · x64";
  }
  const phone = find(".space .phone");
  const items = [
    ["home", "Главная"],
    ["transactions", "Операции"],
    ["reports", "Отчёты"],
    ["investments", "Инвестиции"],
  ];
  const scene = find(".space");
  const controls = find(".slide-controls");
  const caption = find("#caption");
  // These annotations describe the fixed v2.18.1 sample screenshots.
  const highlights = [
    ["В день до зарплаты", "21 250 ₽", find(".readout path")?.getAttribute("d")],
    ["Расходы за месяц", "103 800 ₽", "M4 5h16v14H4ZM8 10h8M8 14h5"],
    [
      "Осталось за год",
      "228 300 ₽",
      "M4 20v-6h3v6ZM11 20V9h3v11ZM18 20V4h3v16Z",
    ],
    ["Портфель", "61 100 ₽", "M3 18l7-7 4 4 7-10M14 5h7v7"],
  ];
  let index = 0;
  function cycle(step, auto = false) {
    if (!auto) stopTour();
    index = (index + step + items.length) % items.length;
    const [file, name] = items[index],
      img = phone.querySelector("img");
    phone.href = img.src = shots + file + ".png";
    img.alt =
      name +
      (product
        ? " · Версия 2.18.1 с демоданными"
        : " · Версия 2.16 с демоданными");
    phone.setAttribute("aria-label", "Увеличить снимок «" + name + "»");
    caption.textContent = name;
    if (product) {
      const [label, value, icon] = highlights[index];
      find(".readout span").textContent = label;
      find(".readout strong").textContent = value;
      find(".readout path").setAttribute("d", icon);
      feedback(find(".readout"), [
        { opacity: 0.3, translate: "0 9px" },
        { opacity: 1, translate: "0 0" },
      ]);
    }
    feedback(img, [{ opacity: 0.35 }, { opacity: 1 }], 300);
  }

  // The progress line is the clock. Pausing it also stops slide changes.
  function stopTour() {
    controls.classList.remove("touring");
    caption.setAttribute("aria-live", "polite");
  }
  if (product) {
    const timer = find(".timer");
    const startTour = () => {
      if (!active || navigator.connection?.saveData) return;
      caption.setAttribute("aria-live", "off");
      controls.classList.add("touring");
    };
    timer.onanimationiteration = () => {
      if (active && controls.classList.contains("touring")) cycle(1, true);
    };
    for (const target of [phone, find(".prev"), find(".next")]) {
      target.addEventListener("focus", stopTour);
      target.addEventListener("pointerdown", stopTour);
    }
    motion.addEventListener("click", () => (active ? startTour() : stopTour()));
    reduced.addEventListener("change", () =>
      active ? startTour() : stopTour(),
    );
    startTour();

    const visible = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const node = entry.target;
        const seen = entry.isIntersecting;
        node.classList.toggle("in-view", seen);
        if (node === scene) controls.classList.toggle("in-view", seen);
        if (seen) node.classList.add("visited");
      }
    });
    for (const node of document.querySelectorAll(
      ".space, .ledger, .landscape, .gauge, .seal, .devices, .plan",
    ))
      visible.observe(node);
    const visibility = () =>
      root.classList.toggle("background", document.hidden);
    document.addEventListener("visibilitychange", visibility);
    visibility();

    const hero = find(".hero");
    let pointerFrame;
    function depth(x, y) {
      cancelAnimationFrame(pointerFrame);
      pointerFrame = requestAnimationFrame(() => {
        scene.style.setProperty("--dx", x + "px");
        scene.style.setProperty("--dy", y + "px");
      });
    }
    hero.addEventListener("pointermove", (event) => {
      if (!active || event.pointerType !== "mouse") return;
      depth(
        24 * (event.clientX / innerWidth - 0.5),
        18 * (event.clientY / innerHeight - 0.5),
      );
    });
    hero.addEventListener("pointerleave", () => depth(0, 0));
    for (const item of document.querySelectorAll("[data-view]")) {
      item.addEventListener("click", () => {
        if (item.getAttribute("aria-pressed") !== "true")
          feedback(find("#selected img"), [{ opacity: 0.45 }, { opacity: 1 }]);
      });
    }
  }
  find(".prev").onclick = () => cycle(-1);
  find(".next").onclick = () => cycle(1);
  find(".slide-controls").onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      cycle(e.key === "ArrowLeft" ? -1 : 1);
    }
  };
  // Keep the zoomed view independent of the two carousels.
  function swipe(target, advance) {
    let start,
      originY,
      dragged = false;
    target.addEventListener(
      "click",
      (e) => {
        if (!dragged || !e.detail) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        dragged = false;
      },
      true,
    );
    target.addEventListener("pointerdown", (e) => {
      dragged = false;
      start = undefined;
      if (
        e.isPrimary &&
        e.pointerType === "touch" &&
        !target.closest(".enlarged")
      ) {
        start = e.clientX;
        originY = e.clientY;
      }
    });
    // Keep a horizontal swipe from triggering browser inertia that swallows the next tap.
    target.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length !== 1) {
          start = undefined;
          return;
        }
        if (start === undefined || !e.cancelable) return;
        const touch = e.touches[0];
        if (
          Math.abs(touch.clientX - start) >
          Math.max(12, Math.abs(touch.clientY - originY))
        )
          e.preventDefault();
      },
      { passive: false },
    );
    target.addEventListener("pointercancel", () => {
      start = undefined;
    });
    target.addEventListener("pointerup", (e) => {
      if (start === undefined) return;
      const dx = e.clientX - start;
      start = undefined;
      if (Math.abs(dx) < 40) return;
      dragged = true;
      advance(dx < 0 ? 1 : -1);
    });
  }
  swipe(phone, cycle);
  swipe(find("#selected"), (step) =>
    find(
      step > 0 ? ".pager button:last-child" : ".pager button:first-child",
    ).click(),
  );
  const gallery = [...items, ["desktop", "Версия для ПК"]];
  const viewer = find("dialog"),
    full = find("#full");
  const imageWindow = find(".image-window"),
    magnify = find(".magnify");
  imageWindow.append(full);
  imageWindow.addEventListener("click", (e) => {
    if (e.target === imageWindow) viewer.close();
  });
  function magnification(on) {
    imageWindow.classList.toggle("enlarged", on);
    magnify.setAttribute("aria-pressed", on);
    magnify.title = on ? "По размеру экрана" : "Увеличить снимок";
    magnify.setAttribute("aria-label", magnify.title);
    imageWindow.tabIndex = on ? 0 : -1;
    imageWindow.scrollTo(0, 0);
  }
  magnify.onclick = () =>
    magnification(!imageWindow.classList.contains("enlarged"));
  let zoomed = 0;
  function showSlide(step) {
    magnification(false);
    zoomed = (zoomed + step + gallery.length) % gallery.length;
    const [file, title] = gallery[zoomed];
    full.src = shots + file + ".png";
    full.alt = title;
    feedback(full, [{ opacity: 0.45 }, { opacity: 1 }], 220);
    find("#slide-title").textContent =
      title + " · " + (zoomed + 1) + " / " + gallery.length;
  }
  for (const a of document.querySelectorAll(".zoom")) {
    a.addEventListener("click", (e) => {
      if (e.shiftKey || e.ctrlKey || e.metaKey) return;
      zoomed = gallery.findIndex(([file]) =>
        a.href.endsWith("/" + file + ".png"),
      );
      showSlide(0);
    });
  }
  swipe(full, showSlide);
  find(".back").onclick = () => showSlide(-1);
  find(".forward").onclick = () => showSlide(1);
  viewer.addEventListener("keydown", (e) => {
    if (e.target === imageWindow && imageWindow.classList.contains("enlarged"))
      return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      showSlide(e.key === "ArrowRight" ? 1 : -1);
    }
  });
  // Amounts and the plotted running totals are integer kopecks, local to this tab.
  const plan = product ? 350000 : 1697100;
  const opening = product ? 2500000 : 56750000;
  const initial = product ? 50000 : 930000;
  const rent = 1000000;
  const daysToPayday = 5;
  const purchases = [];
  const amount = find("#sum");
  const message = find("#error");
  const currency = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
  const money = (k) => currency.format(k / 100) + " ₽";
  const spent = () => purchases.reduce((a, b) => a + b, 0);
  function parse(text) {
    // Permit grouped thousands, never turn a typo such as "1 2" into 12.
    const normalized = text.trim().replace(/[\u00a0\u202f]/g, " ");
    const match = /^(\d+|\d{1,3}(?: \d{3})+)(?:[,.](\d{1,2}))?$/.exec(
      normalized,
    );
    if (!match) return 0;
    const k =
      Number(match[1].replaceAll(" ", "")) * 100 +
      Number((match[2] || "").padEnd(2, "0"));
    return Number.isSafeInteger(k) ? k : 0;
  }
  function plot(total) {
    const values = product
      ? [0, 12000, 28000, initial]
      : [0, 68000, 124000, 362000, 439000, 515000, initial];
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
      path +=
        " C" + mid + " " + prevY + " " + mid + " " + y + " " + x + " " + y;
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
    if (product && find(".ledger").classList.contains("visited")) {
      feedback(
        find("#point"),
        [
          { strokeWidth: 14, strokeOpacity: 0.3 },
          { strokeWidth: 3, strokeOpacity: 1 },
        ],
        550,
      );
      feedback(
        find(".ledger .token"),
        [
          { transform: "none" },
          { transform: "translateY(-9px) rotate(14deg)" },
          { transform: "none" },
        ],
        480,
      );
      feedback(find("#last"), [{ opacity: 0.3 }, { opacity: 1 }]);
    }
    const pct = (total / plan) * 100;
    find("#fraction").textContent =
      rest < 0 && pct < 100.01
        ? "> 100 % бюджета"
        : rest > 0 && pct > 99.99
          ? "< 100 % бюджета"
          : currency.format(pct) + " % бюджета";
    find("#fraction").classList.toggle("over", rest < 0);
    const balance = opening - extra;
    let forecast = "";
    if (product && find("#pay-average")) {
      const free = balance - rent;
      const label = free < 0 ? "Не хватает на аренду" : "В день до зарплаты";
      const value = money(free < 0 ? -free : Math.round(free / daysToPayday));
      find("#pay-label").textContent = label;
      find("#pay-average").textContent = value;
      find("#pay-average").classList.toggle("over", free < 0);
      forecast = ". " + label + " " + value;
    }
    find("#balance").textContent = money(balance);
    find("#total").textContent = money(total);
    find("#last").textContent = purchases.length
      ? "Последняя трата −" + money(purchases.at(-1))
      : "Учебные данные";
    find("#reset").disabled = find("#undo").disabled = !purchases.length;
    find("#status").textContent =
      (rest < 0 ? "Сверх плана " : "Осталось на сегодня ") +
      money(Math.abs(rest)) +
      ". Баланс " +
      money(balance) + forecast;
    clearError();
  }
  find("#demo form").onsubmit = (e) => {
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
    requestAnimationFrame(() => {
      const budget = find("#budget");
      const bounds = budget.getBoundingClientRect();
      const top = Math.max(0, header.getBoundingClientRect().bottom);
      if (bounds.top < top + 24 || bounds.bottom > innerHeight - 16)
        budget.scrollIntoView({ block: "center" });
    });
  };
  function selectExample() {
    clearError();
    for (const el of document.querySelectorAll(".examples button")) {
      el.setAttribute("aria-pressed", parse(amount.value) === parse(el.value));
    }
  }
  selectExample();
  amount.oninput = selectExample;
  for (const item of document.querySelectorAll(".examples button")) {
    item.onclick = () => {
      amount.value = item.value;
      selectExample();
    };
  }
  find("#undo").onclick = () => {
    purchases.pop();
    render();
  };
  find("#reset").onclick = () => {
    purchases.length = 0;
    amount.value = "350";
    selectExample();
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
    const saved = 12000000 - needed;
    find("#collected").textContent = money(saved);
    find(".progress-track i").style.width = saved / 120000 + "%";
    find("#deposit-last").textContent =
      "Последний взнос — " + money(needed - month * (left - 1)) + ".";
    find("#save").setAttribute("aria-valuetext", money(month) + " в месяц");
    find("#part").value = money(month);
    find("#months").value = left + " мес.";
    find("#shortfall").textContent = "Осталось накопить " + money(needed) + ".";
  }
  for (const range of document.querySelectorAll('input[type="range"]')) {
    function paint() {
      range.style.setProperty(
        "--fill",
        (100 * (range.value - range.min)) / (range.max - range.min) + "%",
      );
    }
    range.addEventListener("input", paint);
    paint();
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
    input.oninput = () => {
      fn(Number(input.value));
      input.setAttribute("aria-valuetext", money(Number(input.value) * 100));
    };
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
  const fxButtons = document.querySelectorAll(".units button");
  let unit = "USD";
  const rates = { USD: 90, EUR: 100 };
  for (const b of fxButtons)
    b.onclick = () => {
      if (unit === b.textContent) return;
      unit = b.textContent;
      feedback(find(".exchange .token"), [
        { transform: "rotateY(85deg)" },
        { transform: "rotateY(0deg)" },
      ]);
      find(".exchange .token").src =
        (product ? "lab/" : "") +
        (unit === "USD" ? "dollar.webp" : "euro.webp");
      for (const el of fxButtons) el.setAttribute("aria-pressed", b === el);
      find("#rate").value = rates[unit];
      find("#rate").dispatchEvent(new Event("input"));
    };
  connect("#rate", (n) => {
    rates[unit] = n;
    find("#quote").value = "1 " + unit + " = " + money(n * 100);
    find("#converted").value =
      "+" + currency.format(Math.round(4500000 / n) / 100) + " " + unit;
  });
  connect("#price", (n) => {
    find("#unit").value = money(n * 100);
    find("#gain").className = n === 1000 ? "" : n > 1000 ? "profit" : "loss";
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
    find("#whole").setAttribute("aria-pressed", index === -1);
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
    bar.dataset.amount = a - b;
    button.append(bar, String(k + 1).padStart(2, "0"));
    button.title = months[k] + " · " + money((a - b) * 100000);
    button.setAttribute("aria-label", button.title);
    button.onclick = () => report(k);
    find(".bars").append(button);
  });
  find("#whole").onclick = () => report(-1);
  report(-1);
} else {
  for (const slot of document.querySelectorAll("template[data-orbit]"))
    slot.remove();
}
