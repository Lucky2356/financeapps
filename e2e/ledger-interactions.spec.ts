import { expect, test } from "@playwright/test";

import { openSettled, seedExampleData } from "./helpers";

for (const width of [1366, 360]) {
  const phone = width === 360;
  test.describe(`Фильтры, ${width}px`, () => {
    test.use({ viewport: { width, height: 768 }, hasTouch: phone, isMobile: phone });
    test.describe.configure({ timeout: 120_000 });

    test("выбор размера страницы меняет число строк, сбрасывает номер и сохраняет период", async ({
      page
    }) => {
      await seedExampleData(page);
      await openSettled(page, "/import");
      const file = page.waitForEvent("filechooser");
      await page.getByText("Загрузить CSV", { exact: true }).click();
      const date = new Date(Date.now() - 3 * 86400000).toLocaleDateString("ru-RU");
      const rows = Array.from({ length: 125 }, (_, i) =>
        [date, -100 - i, "Тест " + i, "Продукты", "Дебетовая карта"].join(",")
      );
      await (
        await file
      ).setFiles({
        name: "ledger.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(["Дата,Сумма,Описание,Категория,Счет", ...rows].join("\n"))
      });
      await page
        .getByRole("button", { name: /Далее|Дальше/ })
        .last()
        .click();
      const submit = page.getByRole("button", { name: /Импортировать 125/ });
      await submit.click();
      await expect(submit).toBeHidden();
      await openSettled(page, "/transactions?period=all&limit=20&page=2");
      const displayed = page.getByTestId(phone ? "tx-card" : "tx-row-amount");
      await expect(displayed).toHaveCount(20);
      let previous = 20;
      for (const size of [50, 100, 20]) {
        if (phone) await page.locator(".ledger-toggle").tap();
        const trigger = page.locator("#flt-limit");
        if (!(await trigger.isVisible())) {
          await page.getByRole("button", { name: phone ? /^Сумма, тег/ : /^Фильтры$/ }).click();
        }
        await trigger.click();
        const option = page.getByRole("option", { name: String(size), exact: true });
        if (phone) {
          await option.tap();
          await expect(displayed).toHaveCount(previous);
          await page.getByRole("button", { name: /^Показать ·/ }).tap();
        } else {
          await option.click();
        }
        await expect(displayed).toHaveCount(size);
        previous = size;
        await expect(page).toHaveURL(new RegExp("limit=" + size + "(&|$)"));
        await expect(page).toHaveURL(/period=all/);
        await expect(page).not.toHaveURL(/[?&]page=/);
      }
      if (!phone) return;
      await openSettled(page, "/");
      await page.evaluate(() =>
        document.documentElement.style.setProperty("--fa-safe-top", "48px")
      );
      await page.getByRole("button", { name: "Быстрое добавление операции" }).first().tap();
      const dialog = page.getByRole("dialog");
      await dialog.locator("#fab-amount").fill("98000");
      await dialog.getByLabel("Категория", { exact: true }).first().tap();
      await page.getByRole("option", { name: "Продукты", exact: true }).first().tap();
      await dialog.getByRole("button", { name: "Добавить", exact: true }).tap();
      const warning = page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "втрое больше обычного" });
      const close = warning.locator("[data-close-button]");
      await expect(close).toBeVisible();
      await expect.poll(async () => (await close.boundingBox())?.y).toBeGreaterThanOrEqual(60);
      const target = await close.boundingBox();
      expect(target!.width).toBeGreaterThanOrEqual(48);
      expect(target!.height).toBeGreaterThanOrEqual(48);
      await close.tap();
      await expect(warning).toBeHidden();
    });
  });
}

test("меню категорий не прыгает после первого выбора", async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 1312 });
  await seedExampleData(page);
  await openSettled(page, "/transactions");
  const button = page.getByRole("button", { name: "Категория", exact: true });
  await button.click();
  const menu = page.getByTestId("category-filter-menu");
  const field = (await button.boundingBox())!;
  await expect(menu).toBeVisible();
  const initial = (await menu.boundingBox())!;
  expect(Math.abs(initial.x - field.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(initial.width - Math.max(field.width, 320))).toBeLessThanOrEqual(1);
  expect(initial.x + initial.width).toBeLessThanOrEqual(1900);
  await menu.getByRole("option", { name: "Продукты", exact: true }).click();
  await expect(page).toHaveURL(/categoryId=/);
  await expect
    .poll(async () => {
      const box = await menu.boundingBox();
      return box && Math.max(Math.abs(box.x - initial.x), Math.abs(box.width - initial.width));
    })
    .toBeLessThanOrEqual(1);
  await expect(menu.getByRole("option", { name: "Продукты", exact: true })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("фильтры прогноза при крупном шрифте не сжимают заголовок", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await seedExampleData(page);
  await openSettled(page, "/forecast");
  await page.getByText("Детали прогноза", { exact: true }).click();
  const heading = page.getByText("Плановые события", { exact: true }).first();
  await expect(heading).toBeVisible();
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "20px", "important")
  );
  const filter = page.getByRole("combobox", { name: "Фильтр по категории", exact: true });
  await expect(filter).toBeVisible();
  await expect
    .poll(async () =>
      heading.evaluate(
        (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)
      )
    )
    .toBeLessThan(1.1);
  const clipped = await filter
    .locator("span")
    .first()
    .evaluate((span) => span.scrollWidth > span.clientWidth + 1);
  expect(clipped).toBe(false);
  await filter.click();
  await expect(page.getByRole("option", { name: "Все категории", exact: true })).toBeVisible();
});

test("вычеты: при крупном шрифте оба поля доступны и сохраняются", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await seedExampleData(page);
  await openSettled(page, "/deductions");
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "20px", "important")
  );
  for (const [id, value] of [
    ["tax-paid", "45000"],
    ["children", "2"]
  ]) {
    const field = page.locator("#" + id);
    await expect(field).toBeVisible();
    await field.scrollIntoViewIfNeeded();
    expect((await field.boundingBox())!.width).toBeGreaterThanOrEqual(120);
    await field.click();
    await expect(field).toBeFocused();
    await field.fill(value);
  }
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено.", { exact: true }).first()).toBeVisible();
  await openSettled(page, "/deductions");
  await expect(page.locator("#tax-paid")).toHaveValue("45000");
  await expect(page.locator("#children")).toHaveValue("2");
});

test("ПК: поля переходят в шестерёнку без потери значений", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedExampleData(page);
  await openSettled(page, "/transactions");
  const bar = page.getByTestId("desktop-filters");
  const gear = bar.getByRole("button", { name: "Фильтры", exact: true });
  const panel = page.getByTestId("more-filters-panel");
  const type = bar.getByRole("combobox", { name: "Тип", exact: true });
  const account = bar.getByRole("combobox", { name: "Счет", exact: true });
  await type.click();
  await page.getByRole("option", { name: "Расход", exact: true }).click();
  await expect(page).toHaveURL(/type=EXPENSE/);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "20px", "important")
  );
  await expect(type).toBeHidden();
  await gear.click();
  await expect(type).toHaveText("Расход");
  await account.click();
  await page.getByRole("option", { name: "Дебетовая карта", exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/accountId=/);
  await panel.getByRole("button", { name: "Этот год", exact: true }).click();
  await expect(page).toHaveURL(/from=\d{4}-01-01/);
  await expect(panel.locator("input[type=date]")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await page.setViewportSize({ width: 1900, height: 1000 });
  await expect(account).toHaveText("Дебетовая карта");
  await expect(type).toHaveText("Расход");
  await expect(bar.getByLabel("По", { exact: true })).toHaveValue(/-12-31$/);
  await expect(bar.getByLabel("С", { exact: true })).toHaveValue(/-01-01$/);
});

test("телефон: счёт, сверка и вкладки доступны с крупным шрифтом", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await seedExampleData(page);
  await openSettled(page, "/accounts");
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "20px", "important")
  );
  const strip = page.locator('[data-testid="hub-tabs"][data-surface="mobile"]');
  await expect(strip.getByRole("link", { name: "Счета" })).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByTestId("balance-history")).toContainText("В том числе в целях");
  const actions = page.getByTestId("account-card-actions").first();
  await actions.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Архивировать счет")).toBeVisible();
  await expect(dialog.getByText("Редактировать счет")).toBeVisible();
  await dialog.getByTestId("reconcile-open").click();
  await expect(page.getByTestId("reconcile-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("reconcile-dialog")).toBeHidden();
  await page.getByLabel("Все разделы", { exact: true }).selectOption("/categories");
  await expect(page.getByTestId("category-column-EXPENSE")).toBeVisible();
  await expect(strip.getByRole("link", { name: "Категории" })).toBeInViewport({ ratio: 0.99 });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "20px", "important")
  );
  const card = page.getByTestId("category-column-INCOME").locator(".category-cards > div").first();
  const title = await card.locator("p").first().boundingBox();
  const count = await card.getByRole("link").first().boundingBox();
  expect(title!.x + title!.width <= count!.x || title!.y + title!.height <= count!.y).toBe(true);
  await card.getByRole("button", { name: "Изменить" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});
