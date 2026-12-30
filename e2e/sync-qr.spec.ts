import type { AddressInfo } from "node:net";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { createApp, type App } from "../server/src/main.ts";
import { openSettled, seedExampleData } from "./helpers";

// Два устройства, связанных по картинке, — целиком, в браузере.
//
// Служба поднимается здесь же, а запросы приложения к службе по умолчанию
// перенаправляются на неё: сборка одна, и адрес службы в ней зашит.
// Поток событий обрывается нарочно — он долгий, а проверке он не нужен: данные
// второе устройство забирает при подключении.

const DEFAULT = "https://finance.zagranica.online";

let service: App;
let local: string;

test.beforeAll(async () => {
  service = createApp({ dbPath: ":memory:", adminToken: "propusk", openRegistration: true });
  await new Promise<void>((resolve) => service.server.listen(0, "127.0.0.1", resolve));
  local = `http://127.0.0.1:${(service.server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await service.stop();
});

async function toLocalService(context: BrowserContext) {
  await context.route(`${DEFAULT}/**`, async (route) => {
    const url = route.request().url();
    if (url.includes("/events")) return route.abort();
    // Окно закрывают, пока запрос ещё в пути (поток событий, опрос
    // устройств), — ответить на него уже некому. Это конец проверки, а не
    // её ошибка: Playwright при этом бросает «response has been disposed».
    try {
      const response = await route.fetch({ url: url.replace(DEFAULT, local) });
      await route.fulfill({ response });
    } catch (error) {
      // Playwright cancels background polls when the test fixture is disposed.
      if (!/disposed|closed|Target page, context or browser|route\.(fetch|fulfill): Test ended\./i.test(String(error))) throw error;
    }
  });
}

async function addAccount(page: Page, name: string) {
  await openSettled(page, "/");
  await page.getByRole("button", { name: "Быстрое добавление операции" }).last().click();
  await page.getByRole("button", { name: "+ Новый" }).click();
  const create = page.getByTestId("new-account-dialog");
  await create.getByLabel("Название").fill(name);
  await create.getByRole("button", { name: "Создать" }).click();
  await expect(create).toBeHidden();
  await page.keyboard.press("Escape");
  await openSettled(page, "/accounts");
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
}

async function openSampleAccounts(page: Page) {
  // Устройство выбирает активный профиль самостоятельно. Обе тестовые
  // записи созданы в «Примере», «Основной» должен оставаться пустым.
  const profile = page.getByRole("button", { name: /Финансовый помощник (Основной|Пример)/ });
  await expect(profile).toBeVisible({ timeout: 30_000 });
  if ((await profile.innerText()).includes("Основной")) {
    await expect(page.getByText("Активных счетов: 0")).toBeVisible();
    await profile.click();
    await page.getByRole("dialog").getByText("Пример", { exact: true }).click();
  }
  await expect(page.getByTestId("sample-banner")).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByText("Дебетовая карта", { exact: true }).filter({ visible: true }).first()
  ).toBeVisible({ timeout: 30_000 });
}

async function checkPairing(page: Page) {
  // Дождаться чтения хранилища после перезагрузки до перехода на другой экран.
  await expect(page.getByTestId("sync-on")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Счета", exact: true }).click();
}

test("второе устройство подключается по ссылке из QR без имени и пароля", async ({
  page,
  browser
}) => {
  test.setTimeout(120_000);
  await toLocalService(page.context());

  // Первое устройство: данные есть, синхронизация включается одной кнопкой.
  await seedExampleData(page);
  await openSettled(page, "/settings?section=sync");
  await page.getByRole("button", { name: /Включить синхронизацию/ }).click();
  const offer = page.getByTestId("pair-offer");
  await expect(offer).toHaveAttribute("data-link", /^financeapps:\/\/pair\?/, { timeout: 30_000 });
  const link = (await offer.getAttribute("data-link")) ?? "";
  await expect(page.getByTestId("pairing-qr")).toBeVisible();

  // Второе устройство: совсем новое, первый запуск.
  // Пустое хранилище явно: иначе новое окно получает снимок устройства из
  // настроек прогона — то есть уже заведённый замок.
  const phone = await browser.newContext({
    locale: "ru-RU",
    baseURL: new URL(page.url()).origin,
    storageState: { cookies: [], origins: [] }
  });
  await toLocalService(phone);
  const second = await phone.newPage();
  await second.goto("/");
  await second.getByRole("button", { name: /Синхронизировать устройства/ }).click();
  await second.getByRole("button", { name: /Подключиться к другому устройству/ }).click();
  await second.getByLabel(/ссылк/i).fill(link);
  await second.getByRole("button", { name: "Подключить", exact: true }).click();
  // После выбора синхронизации не должно быть повторного выбора источника данных.
  await second.getByRole("link", { name: "Счета", exact: true }).click({ timeout: 30000 });
  await expect(second.getByRole("heading", { name: "С чего начнём?" })).toHaveCount(0);
  await expect(second.getByRole("dialog", { name: /Добро пожаловать/ })).toHaveCount(0);
  await openSampleAccounts(second);

  // А первое устройство видит, что подключилось второе.
  await expect(page.getByTestId("pair-joined")).toBeVisible({ timeout: 30_000 });
  await phone.close();
});

test("устройство со своими записями предлагает заменить их — и подключается", async ({
  page,
  browser
}) => {
  // Раньше здесь был отказ: «выгрузите копию, очистите данные, подключитесь
  // заново». Теперь выбор на месте: сохранить копию и заменить или заменить.
  test.setTimeout(120_000);
  await toLocalService(page.context());

  await seedExampleData(page);
  await openSettled(page, "/settings?section=sync");
  await page.getByRole("button", { name: /Включить синхронизацию/ }).click();
  const offer = page.getByTestId("pair-offer");
  await expect(offer).toHaveAttribute("data-link", /^financeapps:\/\/pair\?/, { timeout: 30_000 });
  const link = (await offer.getAttribute("data-link")) ?? "";

  // Второе устройство уже ведёт свой учёт: у него свой счёт.
  const laptop = await browser.newContext({
    locale: "ru-RU",
    baseURL: new URL(page.url()).origin
  });
  await toLocalService(laptop);
  const second = await laptop.newPage();
  await seedExampleData(second);
  await addAccount(second, "Счёт только на ноутбуке");

  await openSettled(second, "/settings?section=sync");
  await second.getByRole("button", { name: /Подключиться к другому устройству/ }).click();
  await second.getByLabel(/ссылк/i).fill(link);
  await second.getByRole("button", { name: "Подключить", exact: true }).click();

  // Вместо отказа — выбор. Код при этом не сгорел: подключаемся по нему же.
  const choice = second.getByTestId("replace-local").first();
  await expect(choice).toBeVisible({ timeout: 30_000 });
  const reloaded = second.waitForEvent("framenavigated", { timeout: 30_000 });
  await choice.getByRole("button", { name: "Заменить без копии" }).click();
  await reloaded;
  await second.waitForLoadState("load");

  await checkPairing(second);
  await openSampleAccounts(second);
  await expect(second.getByText("Счёт только на ноутбуке")).toHaveCount(0);
  await laptop.close();
});

async function startMain(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  await expect(page.getByText("Быстрый старт")).toBeVisible({ timeout: 30000 });
}

for (const sample of [false, true]) {
  test.describe(sample ? "Пример" : "Основной", () => {
    if (!sample) test.use({ storageState: { cookies: [], origins: [] } });
    const start = sample ? seedExampleData : startMain;
    test("«Объединить»: свои записи остаются и добавляются к пришедшим", async ({
      page,
      browser
    }) => {
      // Оба устройства успели пожить отдельно — ничего не терять: свои записи
      // добавляются к данным другого устройства.
      test.setTimeout(120_000);
      await toLocalService(page.context());

      await start(page);
      // Пример на обоих устройствах одинаковый. Уникальный счёт покажет,
      // действительно ли пришли данные первого устройства.
      await addAccount(page, "Счёт только на телефоне");
      await openSettled(page, "/settings?section=sync");
      await page.getByRole("button", { name: /Включить синхронизацию/ }).click();
      const offer = page.getByTestId("pair-offer");
      await expect(offer).toHaveAttribute("data-link", /^financeapps:\/\/pair\?/, {
        timeout: 30_000
      });
      const link = (await offer.getAttribute("data-link")) ?? "";

      // Второе устройство уже ведёт свой учёт: у него свой счёт.
      const laptop = await browser.newContext({
        locale: "ru-RU",
        baseURL: new URL(page.url()).origin
      });
      await toLocalService(laptop);
      // Биржа молчит — как в CI, где она недоступна, и как у человека без связи.
      // «Объединить» начинается с выгрузки копии, а копия пересчитывала портфель
      // по бирже: по десять секунд на запрос, полминуты до подключения. Проверка
      // падала по таймауту через раз — смотря когда ответит биржа.
      await laptop.route("https://iss.moex.com/**", () => {});
      const second = await laptop.newPage();
      await start(second);
      await addAccount(second, "Счёт только на ноутбуке");

      await openSettled(second, "/settings?section=sync");
      await second.getByRole("button", { name: /Подключиться к другому устройству/ }).click();
      await second.getByLabel(/ссылк/i).fill(link);
      await second.getByRole("button", { name: "Подключить", exact: true }).click();

      // Вместо отказа — выбор. Код при этом не сгорел: подключаемся по нему же.
      const choice = second.getByTestId("replace-local").first();
      await expect(choice).toBeVisible({ timeout: 30_000 });
      const reloaded = second.waitForEvent("framenavigated", { timeout: 30_000 });
      await choice.getByRole("button", { name: "Объединить с данными другого устройства" }).click();
      await reloaded;
      await second.waitForLoadState("load");

      await checkPairing(second);
      for (const reload of [false, true]) {
        if (reload) await second.reload();
        if (sample) await openSampleAccounts(second);
        for (const name of ["Счёт только на телефоне", "Счёт только на ноутбуке"]) {
          await expect(
            second.getByText(name, { exact: true }).filter({ visible: true })
          ).toHaveCount(1, { timeout: 15000 });
        }
        if (!sample) {
          await expect(second.getByText("Активных счетов: 2")).toBeVisible();
          await expect(second.getByTestId("sample-banner")).toHaveCount(0);
        }
      }
      await laptop.close();
    });
  });
}
