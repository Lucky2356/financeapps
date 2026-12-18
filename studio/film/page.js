const shots = [
  [
    "lake",
    "Цель",
    "Выходные<br>у озера",
    "До поездки три месяца. Из 60 000 ₽ уже есть половина. Как собрать остальное в обычной жизни?",
  ],
  [
    "coffee",
    "Утро",
    "Кофе<br>по пути",
    "Кофе с собой стоит 250 ₽. Четыре раза в месяц можно взять термос из дома и сберечь 1 000 ₽.",
  ],
  [
    "car",
    "Вечер",
    "Дорога<br>домой",
    "Сегодня можно сесть на такси. А можно трижды за месяц выбрать метро и сберечь по 500 ₽ за поездку.",
  ],
  ["sun", "План", "Ближе<br>к озеру", ""],
];
let scene = 0,
  coffee = 0,
  car = 0;
shots.forEach(([file, label], i) => {
  const art = document.createElement("div");
  art.style.backgroundImage = "url(../media/" + file + ".webp)";
  $(".land").append(art);
  const b = document.createElement("button");
  b.innerHTML = "<b>0" + (i + 1) + "</b>" + label;
  b.onclick = () => show(i);
  $(".reel").append(b);
});
function show(n) {
  scene = n;
  $$(".reel button").forEach((el, i) =>
    el.setAttribute("aria-current", String(i === n)),
  );
  $$(".land div").forEach((el, i) => el.classList.toggle("live", i === n));
  $(".eyebrow b").textContent = "0" + (n + 1) + " / 04";
  $("h1").innerHTML = shots[n][2];
  const extra = (coffee + car) * 3;
  const month = (30000 - extra) / 3;
  $("article p").textContent =
    n === 3
      ? "За три месяца ваши решения сберегут " +
        rub(extra) +
        ". Чтобы собрать 60 000 ₽, остаётся откладывать ещё " +
        rub(month) +
        " в месяц. Создайте цель в приложении."
      : shots[n][3];
  $("aside strong").textContent = rub(30000 + extra);
  $(".meter div").style.width = (30000 + extra) / 600 + "%";
  $("aside small").textContent = "Цель 60 000 ₽ · Через три месяца · Пример";
  $(".prev").disabled = n === 0;
  $(".next").disabled = n === 3;
  $(".answers").replaceChildren();
  function action(text, fn) {
    const b = document.createElement("button");
    b.textContent = text;
    b.onclick = fn;
    $(".answers").append(b);
  }
  if (n === 0) action("Начать историю →", () => show(1));
  if (n === 1) {
    action("Взять термос", () => {
      coffee = 1000;
      show(2);
    });
    action("Оставить кофе", () => {
      coffee = 0;
      show(2);
    });
  }
  if (n === 2) {
    action("Поехать на метро", () => {
      car = 1500;
      show(3);
    });
    action("Вызвать такси", () => {
      car = 0;
      show(3);
    });
  }
  if (n === 3) {
    action("Скачать приложение", () => install());
    action("Заново", () => {
      coffee = car = 0;
      show(0);
    });
  }
  if (!matchMedia("(prefers-reduced-motion:reduce)").matches)
    $("article").animate(
      [
        { opacity: 0, translate: "0 15px" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 420 },
    );
}
$(".prev").onclick = () => show(scene - 1);
$(".next").onclick = () => show(scene + 1);
document.addEventListener("keydown", (e) => {
  if (!dialog.open) {
    if (e.key === "ArrowRight") $(".next").click();
    if (e.key === "ArrowLeft") $(".prev").click();
  }
});
show(0);
