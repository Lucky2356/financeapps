const cards = [
  [
    "pig",
    "Накопления",
    "Отложить на мечту",
    "Создайте цель, задайте нужную сумму и добавьте первый взнос.",
    "home",
    "#feefbf",
  ],
  [
    "bag",
    "Учёт",
    "Понять свои траты",
    "Откройте «Учёт», добавьте покупку и выберите категорию.",
    "transactions",
    "#acccfe",
  ],
  [
    "calendar",
    "Планы",
    "Помнить о платежах",
    "Добавьте регулярный платёж и проверьте ближайшую дату в календаре.",
    "transactions",
    "#dbff8c",
  ],
  [
    "bars",
    "Инвестиции",
    "Следить за портфелем",
    "Откройте «Инвестиции», добавьте бумагу и укажите цену покупки.",
    "investments",
    "#ffaab7",
  ],
];
const picks = [];
const deck = $(".deck");
function layout() {
  const n = picks.length;
  $(".undo").disabled = n === 0;
  $(".points").innerHTML = cards
    .map((v, i) => '<i class="' + (i < n ? "filled" : "") + '"></i>')
    .join("");
  $("section").hidden = n === 4;
  $(".result").hidden = n < 4;
  $(".copy p").textContent = n === 4 ? "ГОТОВО" : "0" + (n + 1) + " — 04";
  $("h1").innerHTML =
    n === 4
      ? "Ваши <br>шаги<span>!</span>"
      : "Что для вас <br>важнее<span>?</span>";
  $(".copy p:nth-child(3)").textContent =
    n === 4
      ? picks.some(Boolean)
        ? "Выберите шаг, чтобы посмотреть экран приложения."
        : "Начните с записи первой траты. Посмотрите, как устроен журнал операций."
      : "Листайте вправо, если это ваша цель, или влево, чтобы пропустить. В конце получите план первых шагов.";
  if (n === 4) {
    const list = $(".list");
    list.replaceChildren();
    const chosen = cards.filter((c, i) => picks[i]);
    for (let [img, _, name, info, screen] of chosen.length
      ? chosen
      : [cards[1]]) {
      let b = document.createElement("button");
      b.innerHTML =
        '<img alt="" src="../media/' +
        img +
        '.webp"><span><b>' +
        name +
        "</b>" +
        info +
        "</span>" +
        icon("out");
      b.onclick = () => install(screen);
      list.append(b);
    }
    return;
  }
  deck.innerHTML = cards
    .slice(n)
    .map(
      ([image, group, name, d, s, col], i) =>
        '<div aria-hidden="' +
        (i !== 0) +
        '" class="card" style="--angle:' +
        [-4, 7, -10, 2][i] +
        "deg;--color:" +
        col +
        ";z-index:" +
        (5 - i) +
        '"><div class="row"><span>' +
        group +
        "</span><b>0" +
        (n + i + 1) +
        '</b></div><img src="../media/' +
        image +
        '.webp" alt=""><h2>' +
        name +
        "</h2></div>",
    )
    .join("");
  $(".yes").setAttribute("aria-label", "Выбрать «" + cards[n][2] + "»");
  if (!matchMedia("(prefers-reduced-motion:reduce)").matches)
    deck.animate(
      [
        { opacity: 0.4, translate: "0 8px", rotate: "4deg" },
        { opacity: 1, translate: "0", rotate: "0deg" },
      ],
      220,
    );
}
function choose(v) {
  if (picks.length < 4) {
    picks.push(v);
    layout();
  }
}
$(".pass").onclick = () => choose(false);
$(".yes").onclick = () => choose(true);
$(".restart").onclick = () => {
  picks.length = 0;
  layout();
};
$(".undo").onclick = () => {
  picks.pop();
  layout();
};
let x;
deck.onpointerdown = (e) => {
  x = e.clientX;
  deck.setPointerCapture(e.pointerId);
};
deck.onpointermove = (e) => {
  if (deck.hasPointerCapture(e.pointerId))
    $(".card").style.transform =
      "translateX(" +
      Math.min(50, Math.max(-50, e.clientX - x)) +
      "px) rotate(" +
      ((e.clientX - x) * 0.12 - 4) +
      "deg)";
};
deck.onpointerup = (e) => {
  if (Math.abs(e.clientX - x) > 45) choose(e.clientX > x);
  else $(".card").style.transform = "";
};
deck.onpointercancel = () => ($(".card").style.transform = "");
layout();
