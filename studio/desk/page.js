const canvas = $("#wall"),
  ctx = canvas.getContext("2d");
let dusk = false;
function wallpaper() {
  let seed = 812;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function rect(x, y, w, h, c) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
  }
  function disk(x, y, r, col) {
    for (let j = -r; j <= r; j++) {
      let half = Math.round(Math.sqrt(r * r - j * j));
      rect(x - half, y + j, 2 * half + 1, 1, col);
    }
  }
  let sky = dusk
    ? ["#442078", "#6d50b4", "#b979cd", "#ed93a9", "#fdac91"]
    : ["#609ae4", "#6babe8", "#78c3ef", "#95dcf9", "#cfecf9"];
  for (let i = 0; i < 5; i++) {
    rect(0, i * 41, 640, 45, sky[i]);
    if (i > 0)
      for (let x = 0; x < 640; x += 2)
        rect(x, i * 41 - rand() * 5, 1, 1, sky[i]);
  }
  disk(509, 99, 44, dusk ? "#ffcd68" : "#fff79f");
  for (let j = 0; j < 20; j++) {
    let x = rand() * 690 - 25,
      y = 26 + rand() * 133;
    let col = dusk ? "#ffb0ac" : "#ffffef";
    if (Math.abs(x - 480) < 106 && y > 45) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 640, Math.floor(y) + 4);
    ctx.clip();
    for (let i = 0; i < 9; i++)
      disk(x + rand() * 73, y, 3 + Math.floor(rand() * 12), col);
    rect(x - 12, y + 1, 112, 3, col);
    ctx.restore();
  }
  for (let i = 0; i < 110; i++) rect(rand() * 640, rand() * 130, 1, 1, "#fff");
  const hills = dusk
    ? ["#a968af", "#704a9c", "#4f417e", "#353066"]
    : ["#ae9bdf", "#8b81d3", "#686abb", "#375697"];
  for (let i = 0; i < 4; i++) {
    let jitter = 0;
    for (let x = 0; x < 640; x++) {
      jitter = jitter * 0.92 + rand() * 2 - 1;
      const y =
        145 +
        i * 25 +
        Math.sin(x * 0.022 + i * 2) * 22 +
        Math.cos(x * 0.06 + i) * 8 +
        jitter;
      rect(x, y, 1, 265 - y, hills[i]);
      if (i == 0 && y < 130)
        rect(x, y, 1, Math.floor((130 - y) * 0.57 + rand() * 3), "#ffe9e8");
    }
  }
  rect(0, 235, 640, 125, dusk ? "#8157b0" : "#658dda");
  for (let i = 0; i < 1400; i++) {
    let x = 640 * rand(),
      y = rand() * 120;
    rect(
      x,
      y + 235,
      rand() * 17,
      1,
      Math.abs(x - 504) < rand() * 54
        ? "#ffdf97"
        : rand() < 0.4
          ? sky[2]
          : hills[2],
    );
  }
  for (let i = 0; i < 3; i++) {
    const c = (
      dusk
        ? ["#573374", "#372456", "#211e45"]
        : ["#34648d", "#224873", "#19294e"]
    )[i];
    for (let x = 0; x < 640; x++) {
      const y =
        322 + i * 38 + 18 * Math.sin(x * 0.035 + i) - Math.abs(x - 327) * 0.25;
      if (y < 360) rect(x, y, 1, 360 - y, c);
      if (rand() < 0.15 && y < 395) {
        let h = Math.floor((10 + rand() * 38) * (i + 1) * 0.7);
        for (let j = 0; j < h; j++) {
          const w = Math.floor(j * 0.14 * (0.6 + rand() * 0.57));
          rect(x - w, y - h + j, 1 + 2 * w, 1, c);
        }
      }
    }
  }
}
wallpaper();
$(".wall").onclick = () => {
  dusk = !dusk;
  wallpaper();
};
setInterval(clock, 10000);
function clock() {
  $("time").textContent = new Date().toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
clock();
const icons = [
  '<path fill="#ffc756" d="M2 7h8l2 3h16v16H2Z"/><path fill="#e78633" d="M18 14h12v8H18Z"/><path d="M21 18h3"/>',
  '<rect fill="#fcf5dd" x="3" y="2" width="24" height="26"/><path stroke-width="4" stroke="#7642cb" d="M9 23v-6m6 6V7m6 16V12"/>',
  '<path fill="#ffb5ce" d="M2 6h9l3 3h13v17H2Z"/><path fill="#ffebaf" d="M2 26l3-14h25l-3 14Z"/>',
  '<rect fill="#d2efa2" x="3" y="2" width="24" height="26"/><path d="M16 7v14l-7-7m7 7 6-7"/>',
];
const names = ["Кошелёк", "Отчёт", "Экраны", "Скачать"];
$("nav").innerHTML = icons
  .map(
    (p, i) =>
      '<button><svg aria-hidden="true" viewBox="0 0 32 32" stroke="#1d1930" stroke-width="2" shape-rendering="crispEdges">' +
      p +
      "</svg><span>" +
      names[i] +
      "</span></button>",
  )
  .join("");
const items = [
  ["Кафе", 410],
  ["Транспорт", 90],
];
const categories = ["Кафе", "Продукты", "Транспорт", "Дом", "Досуг"];
let tab = 0;
const win = $("section");
function view(i) {
  if (i === 2 || i === 3) {
    install(i === 2 ? "desktop" : undefined);
    return;
  }
  tab = i;
  win.hidden = false;
  $(".bar b").textContent = i ? "Отчёт за день" : "Мой кошелёк";
  $(".start span").textContent = names[i];
  const total = items.reduce((s, item) => s + item[1], 0);
  const body = $(".body");
  if (i === 0) {
    body.innerHTML =
      "<p>ДЕМО / ОСТАЛОСЬ НА ДЕНЬ</p><h1>" +
      rub(3000 - total) +
      "</h1><form><label>Категория<select>" +
      categories.map((c) => "<option>" + c + "</option>").join("") +
      '</select></label><label>Сумма, ₽<input type="number" step="1" min="1" max="9999999" value="350" required></label><button class="btn">+ Записать расход</button></form><div class="transactions">' +
      items
        .slice(-3)
        .reverse()
        .map(
          ([n, a]) =>
            '<div class="row"><span>' +
            n +
            "</span><b>− " +
            rub(a) +
            "</b></div>",
        )
        .join("") +
      '<div class="row"><button id="undo">Отменить</button><button id="report">К отчёту →</button></div></div>';
    $("#report").onclick = () => view(1);
    $("#undo").disabled = !items.length;
    $("#undo").onclick = () => {
      items.pop();
      view(0);
    };
    $(".body form").onsubmit = (e) => {
      e.preventDefault();
      items.push([$(".body select").value, +$(".body input").value]);
      view(0);
    };
  } else {
    body.innerHTML =
      "<p>ДЕМО / ПОТРАЧЕНО</p><h1>" +
      rub(total) +
      "</h1>" +
      categories
        .map((c) => {
          const v = items
            .filter((a) => a[0] === c)
            .reduce((s, a) => s + a[1], 0);
          return v
            ? '<div class="summary">' +
                c +
                " · " +
                rub(v) +
                '<div style="width:' +
                (v / total) * 100 +
                '%"></div></div>'
            : "";
        })
        .join("") +
      '<button class="btn">← К кошельку</button>';
    $(".body button").onclick = () => view(0);
  }
  keep();
}
$$("nav button").forEach((b, i) => (b.onclick = () => view(i)));
$(".hide").onclick = () => (win.hidden = true);
$(".start").onclick = () => view(tab);
let pos = [0, 0],
  start;
function keep() {
  if (innerWidth <= 850) pos = [0, 0];
  win.style.translate = "none";
  if (innerWidth <= 850) return;
  const r = win.getBoundingClientRect();
  pos[0] = Math.max(-r.left + 10, Math.min(innerWidth - r.right - 10, pos[0]));
  pos[1] = Math.max(47 - r.top, Math.min(innerHeight - 48 - r.top, pos[1]));
  win.style.translate = pos.join("px ") + "px";
}
const bar = $(".bar");
bar.onpointerdown = (e) => {
  if (innerWidth > 850 && !e.target.closest("button")) {
    start = [e.clientX - pos[0], e.clientY - pos[1]];
    bar.setPointerCapture(e.pointerId);
  }
};
bar.onpointermove = (e) => {
  if (bar.hasPointerCapture(e.pointerId)) {
    pos = [e.clientX - start[0], e.clientY - start[1]];
    keep();
  }
};
window.addEventListener("resize", keep);
view(0);
