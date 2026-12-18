const months = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь"];
const amounts = [
  [97000, 31000, 24000, 8500, 11500],
  [114000, 31000, 21500, 7000, 14500],
  [120000, 36000, 23500, 14000, 11500],
  [124000, 36000, 31500, 8500, 16000],
  [96000, 36000, 19000, 10000, 11000],
  [135000, 36000, 26000, 13500, 16000],
];
const labels = ["Жильё", "Покупки", "Транспорт", "Отдых", "Свободно"];
const tones = ["#0aaf91", "#5986ec", "#f5ae46", "#b289ec", "#297366"];
let month = 2,
  focus = 1,
  data,
  target,
  now;
const svg = $(".bands svg");
const slider = $("#amount");
const dest = $(".dest");
dest.innerHTML = labels
  .map(
    (n, i) =>
      '<button style="--tone:' +
      tones[i] +
      '"><i></i>' +
      n +
      "<b></b><small></small></button>",
  )
  .join("");
function choose(i) {
  focus = i;
  update();
}
$$(".dest button").forEach((el, i) => (el.onclick = () => choose(i)));
let frame;
function paint() {
  let from = 100;
  svg.innerHTML =
    "<defs>" +
    tones
      .map(
        (c, i) =>
          '<linearGradient id="t' +
          i +
          '" x1="0%" x2="95%"><stop stop-color="#1f8982"/><stop offset="1" stop-color="' +
          c +
          '"/></linearGradient>',
      )
      .join("") +
    "</defs>";
  now.forEach((value, i) => {
    const mid = i * 92 + 46,
      h = value * 260,
      finish = Math.min(54, h),
      bottom = from + h;
    let p =
      "M0 " +
      from +
      " C370 " +
      from +
      " 370 " +
      (mid - finish / 2) +
      " 760 " +
      (mid - finish / 2) +
      " v" +
      finish +
      " C370 " +
      (mid + finish / 2) +
      " 370 " +
      bottom +
      " 0 " +
      bottom +
      "Z";
    svg.insertAdjacentHTML(
      "beforeend",
      '<path class="flow" data-i="' +
        i +
        '" d="' +
        p +
        '" fill="url(#t' +
        i +
        ')" opacity="' +
        (i === focus ? 1 : 0.64) +
        '"/>' +
        (h > 6
          ? '<path class="stream" d="M0 ' +
            (from + h / 2) +
            " C370 " +
            (from + h / 2) +
            " 370 " +
            mid +
            " 760 " +
            mid +
            '"/>'
          : ""),
    );
    from = bottom;
  });
}
svg.onclick = (e) => {
  if (e.target.dataset.i !== undefined) choose(+e.target.dataset.i);
};
function update() {
  const [total, ...values] = data;
  const rest = total - values.reduce((a, b) => a + b, 0);
  values.push(rest);
  $(".empty").hidden = total !== 0;
  target = values.map((v) => v / Math.max(total, 1));
  $(".income b").textContent = rub(total);
  $$(".dest button").forEach((btn, i) => {
    btn.setAttribute("aria-pressed", String(i === focus));
    btn.querySelector("b").textContent = rub(values[i]);
    btn.querySelector("small").textContent = Math.round(100 * target[i]) + "%";
  });
  $(".category p").textContent = focus === 4 ? "ИЗМЕНИТЬ" : "КАТЕГОРИЯ";
  $(".category h2").textContent = focus === 4 ? "Доход" : labels[focus];
  slider.min = focus === 4 ? total - rest : 0;
  slider.max = focus === 4 ? 250000 : rest + values[focus];
  slider.value = focus === 4 ? total : values[focus];
  $("output").textContent = rub(+slider.value);
  $("label").textContent = focus === 4 ? "Доход за месяц" : "Сумма за месяц";
  $(".free b").textContent = rub(rest);
  cancelAnimationFrame(frame);
  const before = now || target,
    start = performance.now();
  function animate(t) {
    let k = matchMedia("(prefers-reduced-motion:reduce)").matches
      ? 1
      : Math.min(1, Math.max(0, (t - start) / 340));
    now = target.map((v, i) => v + (before[i] - v) * (1 - k) ** 3);
    paint();
    if (k < 1) frame = requestAnimationFrame(animate);
  }
  frame = requestAnimationFrame(animate);
}
const books = amounts.map((a) => a.slice());
function period(m) {
  month = m;
  data = books[m];
  $(".period strong").textContent = months[m];
  $(".period button").disabled = !month;
  $(".period button:last-child").disabled = month === 5;
  update();
}
slider.oninput = () => {
  data[focus === 4 ? 0 : focus + 1] = +slider.value;
  update();
};
$(".reset").onclick = () => {
  books[month] = amounts[month].slice();
  period(month);
};
$$(".period button").forEach(
  (b, i) => (b.onclick = () => period(month + (i ? 1 : -1))),
);
period(month);
