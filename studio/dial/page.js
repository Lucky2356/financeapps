let money = 45000;
const days = $("#days"),
  bills = $("#bills"),
  dial = $(".knob");
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
function numeric(el) {
  return clamp(Math.round(+el.value), +el.min, +el.max);
}
function change(v) {
  money = clamp(Math.round(v / 500) * 500, 0, 100000);
  const available = money - numeric(bills);
  dial.style.setProperty("--angle", (money / 100000) * 270 - 135 + "deg");
  dial.setAttribute("aria-valuenow", money);
  dial.setAttribute("aria-valuetext", rub(money));
  $(".balance b").textContent = rub(money);
  $("output").textContent = Math.floor(
    Math.max(0, available) / numeric(days),
  ).toLocaleString("ru-RU");
  $(".lcd .row").firstChild.textContent =
    available < 0 ? "НЕ ХВАТАЕТ " : "МОЖНО ТРАТИТЬ ";
  $(".lcd span").textContent = available < 0 ? "₽" : "₽ / ДЕНЬ";
  if (available < 0)
    $("output").textContent = (-available).toLocaleString("ru-RU");
  $(".bars").style.width =
    Math.max(0, (available / Math.max(1, money)) * 100) + "%";
  for (let input of [days, bills]) {
    input.previousElementSibling.disabled = numeric(input) <= +input.min;
    input.nextElementSibling.disabled = numeric(input) >= +input.max;
  }
  $(".balance button").disabled = money === 0;
  $(".balance button:last-child").disabled = money === 100000;
}
for (let input of [days, bills]) {
  input.oninput = () => change(money);
  input.onchange = () => {
    input.value = numeric(input);
    change(money);
  };
  function inc(n) {
    input.value = clamp(
      numeric(input) + n * (+input.step || 1),
      +input.min,
      +input.max,
    );
    change(money);
  }
  input.previousElementSibling.onclick = () => inc(-1);
  input.nextElementSibling.onclick = () => inc(1);
}
$$(".balance button").forEach(
  (b, i) => (b.onclick = () => change(money + (i ? 500 : -500))),
);
dial.onkeydown = (e) => {
  let d = {
    ArrowLeft: -500,
    ArrowRight: 500,
    ArrowDown: -500,
    ArrowUp: 500,
    Home: -100000,
    End: 100000,
    PageDown: -5000,
    PageUp: 5000,
  }[e.key];
  if (d) {
    e.preventDefault();
    change(money + d);
  }
};
function turn(e) {
  const r = dial.getBoundingClientRect(),
    x = e.clientX - r.left - r.width / 2,
    y = e.clientY - r.top - r.height / 2;
  if (Math.hypot(x, y) < r.width * 0.09) return;
  const angle = (Math.atan2(x, -y) * 180) / Math.PI;
  if (Math.abs(angle) > 145) return;
  change(((angle + 135) / 270) * 100000);
}
dial.onpointerdown = (e) => {
  dial.setPointerCapture(e.pointerId);
  turn(e);
};
dial.onpointermove = (e) => {
  if (dial.hasPointerCapture(e.pointerId)) turn(e);
};
$(".reset").onclick = () => {
  days.value = 12;
  bills.value = 15000;
  change(45000);
};
change(money);
