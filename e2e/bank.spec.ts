import { expect, test, type Page } from "@playwright/test";

import { openSettled, seedExampleData } from "./helpers";

// Траты из уведомлений банка: предложение на главной → «Записать».
// Само уведомление приходит от Android (BankNotifications.kt) — здесь его
// подкладываем туда же, куда кладёт BankWatch, уже разобранным.

async function suggest(page: Page, items: Array<{ id: string; amount: number; merchant: string }>) {
  await page.evaluate((list) => {
    const now = Date.now();
    const day = new Date(now);
    const pad = (value: number) => String(value).padStart(2, "0");
    const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    const stored = list.map((item, index) => ({
      ...item,
      type: "EXPENSE",
      card: null,
      date,
      at: now - index * 60_000,
      app: "Т-Банк",
      source: `Покупка ${item.amount} ₽, ${item.merchant}`
    }));
    localStorage.setItem("bank-suggestions", JSON.stringify(stored));
  }, items);
}

test("неоднозначный счёт требует выбора даже после обучения категории", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedExampleData(page);

  // Эмулируем старую очередь при обновлении. После миграции WebView
  // больше не подмешивает открытые данные в зашифрованную очередь.
  await suggest(page, [
    { id: "n1", amount: 777, merchant: "Лавка-проверки" },
    { id: "n2", amount: 333, merchant: "Лавка-проверки" }
  ]);
  await openSettled(page, "/");
  const card = page.getByTestId("bank-suggestions");
  await expect(card).toContainText("Лавка-проверки");
  await expect(card).toContainText("777");

  // Категорию не угадать — открывается быстрое добавление, всё уже вписано.
  expect(await page.evaluate(() => localStorage.getItem("bank-suggestions"))).toBeNull();
  await card.getByTestId("bank-record").first().click();
  const form = page.getByRole("dialog");
  await expect(form.locator("#fab-amount")).toHaveValue(/777/);
  await expect(form.locator("#fab-description")).toHaveValue("Лавка-проверки");
  await form.locator("#fab-category").click();
  await page.getByRole("option", { name: /Продукты/ }).first().click();
  await selectAndConfirm(page);
  await expect(form).toBeHidden();
  await expect(card.getByTestId("bank-suggestion")).toHaveCount(1);

  // Категория известна, но банк не указал карту. Повторно выбираем счёт.

  await openSettled(page, "/");
  await page.getByTestId("bank-suggestions").getByTestId("bank-record").click();
  await expect(form.locator("#fab-category")).toContainText("Продукты");
  await selectAndConfirm(page);
  await expect(page.getByTestId("bank-suggestions")).toBeHidden();

  await openSettled(page, "/transactions?period=all&q=Лавка-проверки");
  await expect(page.locator("tbody tr:has(td:nth-child(6))")).toHaveCount(2);
});

test("«Не записывать» убирает предложение", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedExampleData(page);
  await suggest(page, [
    { id: "d1", amount: 120, merchant: "Кофейня-проверки" },
    { id: "d2", amount: 90, merchant: "Булочная-проверки" }
  ]);
  await openSettled(page, "/");
  const rows = page.getByTestId("bank-suggestion");
  await expect(rows).toHaveCount(2);
  await rows.first().getByTestId("bank-dismiss").click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Булочная-проверки");
});

async function selectAndConfirm(page: Page) {
  const form = page.getByRole("dialog");
  await form.locator("#fab-account").click();
  await page.getByRole("option", { name: /Наличные/ }).first().click();
  await form.getByLabel("Сумма, счёт и вид операции верны").check();
  await form.getByRole("button", { name: "Добавить", exact: true }).click();
}

test("телефон: точная сумма, отмена, повторная проверка и возврат после перезагрузки", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await seedExampleData(page);
  await suggest(page, [{ id: "cents", amount: 149.9, merchant: "Магазин-проверки" }]);
  await openSettled(page, "/");
  await page.evaluate(() => document.documentElement.style.setProperty("font-size", "150%", "important"));
  const row = page.getByTestId("bank-suggestion");
  await expect(row).toContainText("149,90");
  await row.getByTestId("bank-record").click();
  const dialog = page.getByRole("dialog");
  const check = dialog.getByLabel("Сумма, счёт и вид операции верны");
  await check.check();
  await dialog.locator("#fab-amount").fill("200");
  await expect(check).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Вернуть в список" })).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
  await dialog.getByRole("button", { name: "Вернуть в список" }).click();
  await expect(dialog).toBeHidden();
  await row.getByTestId("bank-record").click();
  await expect(dialog.locator("#fab-amount")).toHaveValue("200");
  await dialog.getByText("Показать уведомление").click();
  await expect(dialog).toContainText("Покупка 149.9 ₽");
  await dialog.getByRole("button", { name: "Вернуть в список" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(row).toContainText("149,90");
  await row.getByTestId("bank-record").click();
  await expect(dialog.locator("#fab-amount")).toHaveValue(/149[.,]9/);
  await expect(check).not.toBeChecked();
});

test("ещё пять предложений и отмена отклонения", async ({ page }) => {
  await seedExampleData(page);
  await suggest(page, Array.from({ length: 10 }, (_, n) => ({
    id: "batch" + n, amount: 150 + n, merchant: "Магазин-проверки-" + n
  })));
  await openSettled(page, "/");
  const card = page.getByTestId("bank-suggestions");
  const rows = card.getByTestId("bank-suggestion");
  await expect(rows).toHaveCount(5);
  await card.getByRole("button", { name: "Показать ещё 5" }).click();
  await expect(rows).toHaveCount(10);
  await rows.first().getByTestId("bank-dismiss").click();
  await expect(rows).toHaveCount(9);
  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Отменить" }).click();
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText("Магазин-проверки-0");
});
