import { expect, test } from "@playwright/test";

import { loadExample } from "./helpers";

// Замок целиком, на чистом устройстве: первый запуск, проверка кода, запирание
// при перезапуске, неверный пароль, восстановление по коду.
//
// Общий снимок хранилища (e2e/vault.setup.ts) здесь не годится: в нём замок уже
// заведён, а проверяется как раз то, как он заводится.
test.use({ storageState: { cookies: [], origins: [] } });

const PASSWORD = "длинный-пароль-1";

/**
 * Сообщение об ошибке В ФОРМЕ.
 *
 * Не getByRole("alert"): у Next есть свой невидимый объявитель маршрутов с той
 * же ролью, и проверка спотыкалась не о приложение, а о двусмысленность.
 */
function formError(page: import("@playwright/test").Page) {
  return page.locator('p[role="alert"]');
}

/**
 * Перезапуск приложения: перезагрузка уносит ключ книги из памяти вкладки —
 * ровно как закрытие окна.
 *
 * Без повторов и без пауз. Повторы тут были, пока пример загружался вручную:
 * приложение после записи перезагружает себя само, и начатый в этот миг переход
 * браузер обрывал. Теперь пример грузится общим помощником, который этой
 * перезагрузки дожидается, — и обрываться стало нечему.
 */
async function restart(page: import("@playwright/test").Page) {
  await page.goto("/");
}

/**
 * Выбрать «Хотите сразу защитить данные паролем?» на первом экране.
 *
 * Первый запуск о пароле не спрашивает: «Начать с нуля» ведёт сразу в
 * приложение. Все проверки замка идут по ветке «с паролем» — ветка «без» живёт
 * своей проверкой ниже.
 */
async function choosePassword(page: import("@playwright/test").Page) {
  await page.goto("/");
  const withPassword = page.getByRole("button", { name: "Хотите сразу защитить данные паролем?" });
  await withPassword.waitFor({ state: "visible", timeout: 30_000 });
  await withPassword.click();
  await page.getByLabel("Пароль", { exact: true }).waitFor({ state: "visible" });
}

/** Проходит первый запуск и возвращает выписанный код восстановления. */
async function firstRun(page: import("@playwright/test").Page): Promise<string[]> {
  await choosePassword(page);
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Ещё раз").fill(PASSWORD);
  await page.getByRole("button", { name: "Задать пароль" }).click();

  await expect(page.getByRole("heading", { name: "Запишите код восстановления" })).toBeVisible({
    timeout: 60_000
  });
  const words = await page.locator("ol li span.font-medium").allInnerTexts();
  await page.getByRole("button", { name: "Я записал" }).click();
  return words;
}

/** Отвечает на вопрос «введите слова под номерами …» по выписанному коду. */
async function answerVerification(page: import("@playwright/test").Page, words: string[]) {
  const fields = page.locator('input[id^="vault-word-"]');
  for (let slot = 0; slot < 2; slot++) {
    const label = await page.locator(`label[for="vault-word-${slot}"]`).innerText();
    await fields.nth(slot).fill(words[Number(label.replace(/\D+/g, "")) - 1]);
  }
}

test("первый запуск спрашивает, откуда взять данные, раньше всего", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "С чего начнём?" })).toBeVisible({
    timeout: 30_000
  });
  // Все три способа названы сразу, а не спрятаны: до сих пор про два из них
  // человек узнавал случайно.
  await expect(page.getByRole("button", { name: "Начать с нуля" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Восстановить из файла" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Синхронизировать устройства/ })).toBeVisible();
  // Ни боковой панели, ни кнопки добавления: под замком нажимать нечего.
  await expect(page.getByRole("button", { name: "Быстрое добавление операции" })).toHaveCount(0);
});

test("короткий пароль и опечатка во втором поле не пропускаются", async ({ page }) => {
  await choosePassword(page);
  await page.getByLabel("Пароль", { exact: true }).fill("корот");
  await page.getByLabel("Ещё раз").fill("корот");
  await page.getByRole("button", { name: "Задать пароль" }).click();
  await expect(formError(page)).toContainText("восьми знаков");

  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Ещё раз").fill(`${PASSWORD}!`);
  await page.getByRole("button", { name: "Задать пароль" }).click();
  await expect(formError(page)).toContainText("не совпадают");
});

test("код восстановления показывают и заставляют доказать, что записали", async ({ page }) => {
  const words = await firstRun(page);
  expect(words).toHaveLength(12);

  // Неверное слово дальше не пускает — иначе проверка была бы украшением.
  await expect(page.getByRole("heading", { name: "Проверим, что записали" })).toBeVisible();
  const fields = page.locator('input[id^="vault-word-"]');
  await fields.nth(0).fill("заведомоневерно");
  await fields.nth(1).fill("иэтотоже");
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(formError(page)).toContainText("Не сходится");
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toHaveCount(0);

  await answerVerification(page, words);
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });
});

test("после перезапуска книга заперта, и верный пароль её открывает", async ({ page }) => {
  const words = await firstRun(page);
  await answerVerification(page, words);
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });

  await restart(page);
  await expect(page.getByRole("heading", { name: "Данные заперты" })).toBeVisible({
    timeout: 30_000
  });

  await page.getByLabel("Пароль", { exact: true }).fill("не тот пароль");
  await page.getByRole("button", { name: "Открыть" }).click();
  await expect(formError(page)).toContainText("Не подходит");

  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Открыть" }).click();
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });
});

test("забытый пароль чинится кодом, и записанное остаётся на месте", async ({ page }) => {
  const words = await firstRun(page);
  await answerVerification(page, words);
  await page.getByRole("button", { name: "Готово" }).click();

  // Что-нибудь записываем, чтобы было что терять. Через общий помощник, а не
  // руками: он дожидается, пока приложение допишет пример и перезагрузит себя.
  // Без этого ожидания следующий переход уводил страницу посреди записи, и
  // терялся не замок, а сам пример — проверка ловила собственную гонку.
  await loadExample(page);

  await restart(page);
  await expect(page.getByRole("heading", { name: "Данные заперты" })).toBeVisible({
    timeout: 30_000
  });
  await page.getByRole("button", { name: "Забыли пароль?" }).click();

  await page.getByLabel("Код восстановления").fill(words.join(" "));
  await page.getByLabel("Новый пароль").fill("совсем-другой-пароль");
  await page.getByRole("button", { name: "Восстановить доступ" }).click();

  // Внутрь пустили, и книга та же — пример на месте, а не пустая книга.
  await expect(page.locator("main")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toHaveCount(0);
});

test("галка «не спрашивать» убирает вопрос при следующем запуске", async ({ page }) => {
  const words = await firstRun(page);
  await answerVerification(page, words);
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });

  await restart(page);
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Не спрашивать на этом устройстве").check();
  await page.getByRole("button", { name: "Открыть" }).click();
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });

  await restart(page);
  await expect(page.getByRole("heading", { name: "Данные заперты" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });
});

test("без пароля: приложение открывается сразу и остаётся открытым", async ({ page }) => {
  // Ветка ради которой всё и затевалось: человек скачал приложение записать
  // вчерашний поход в магазин, а не придумывать пароль и переписывать на бумагу
  // двенадцать слов. Проверяется, что путь до первой операции — одна кнопка.
  await page.goto("/");
  await page.getByRole("button", { name: "Начать с нуля" }).click();

  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 60_000
  });

  // И перезапуск ничего не спрашивает: ключ помнит устройство.
  await restart(page);
  await expect(page.getByRole("heading", { name: "Данные заперты" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });
});

test("из файла: экран просит копию и не принимает что попало", async ({ page }) => {
  // Полное восстановление проверяется на уровне обработчика; здесь — сама
  // ветка: что она есть, что просит именно файл копии и что отказ понятен.
  // Человек, поставивший приложение на новый компьютер, приходит сюда с
  // файлом в руках, и «не тот файл» он должен прочитать словами.
  await page.goto("/");
  await page.getByRole("button", { name: "Восстановить из файла" }).click();

  await expect(page.getByRole("heading", { name: "Выберите файл резервной копии" })).toBeVisible({
    timeout: 60_000
  });

  await page.setInputFiles("#vault-backup", {
    name: "не-копия.json",
    mimeType: "application/json",
    buffer: Buffer.from("это не json")
  });
  await page.getByRole("button", { name: "Восстановить", exact: true }).click();
  await expect(page.locator('p[role="alert"]')).toContainText("не похож на резервную копию");

  // Выход есть: не нашедший файл не остаётся запертым на этом экране.
  await page.getByRole("button", { name: "Пропустить и начать с нуля" }).click();
  await expect(page.getByRole("button", { name: "Загрузить пример" })).toBeVisible({
    timeout: 30_000
  });
});

test("Черновик зашифрован и не возвращается после полной очистки", async ({ page }) => {
  test.setTimeout(135000);
  page.setDefaultTimeout(18000);
  const b = (name: string) => page.getByRole("button", { name, exact: true }).first();
  const words = await firstRun(page);
  await answerVerification(page, words);
  await b("Готово").click();
  await page.getByTestId("setup-guide").getByRole("button", { name: "Настроить" }).click();
  const setup = page.getByTestId("accounts-quick-setup");
  await setup.getByLabel("Сколько сейчас на счёте «Карта»").fill("5000");
  await setup.getByLabel("Сколько сейчас на счёте «Наличные»").fill("300");
  await setup.getByRole("button", { name: "Создать (2)" }).click();
  await expect(setup).toBeHidden();
  await b("Быстрое добавление операции").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Сумма").fill("1985");
  await dialog.getByLabel(/Описание/).fill("DEMO-MARKER-219");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const marker = () =>
    page.evaluate(() =>
      Object.values(localStorage).some((v: string) => v.includes("DEMO-MARKER-219"))
    );
  expect(await marker()).toBe(false);
  const unlock = async () => {
    await expect(page.getByRole("heading", { name: "Данные заперты" })).toBeVisible({
      timeout: 20000
    });
    expect(await marker()).toBe(false);
    await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
    await b("Открыть").click();
  };
  await page.goto("/settings?section=data");
  await unlock();
  await b("Быстрое добавление операции").click();
  await expect(dialog.getByLabel(/Описание/)).toHaveValue("DEMO-MARKER-219");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await b("Очистить").click();
  const go = page.waitForEvent("load");
  await b("Да, удалить всё").click();
  await go;
  expect(await marker()).toBe(false);
  await unlock();
  await b("Быстрое добавление операции").click();
  await dialog.getByLabel("Сумма").waitFor();
  await expect(dialog.getByLabel(/Описание/)).toHaveValue("");
});
