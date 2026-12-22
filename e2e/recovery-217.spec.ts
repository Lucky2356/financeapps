import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });

test("confirmed transfers survive a renderer crash and a discarded draft stays unposted", async ({
  page,
  context,
  browserName
}) => {
  test.skip(browserName !== "chromium", "CDP renderer crash test");
  test.setTimeout(120000);
  await page.goto("/");
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  await page
    .getByText("Добавьте счёт")
    .locator("xpath=ancestor::*[.//button][1]")
    .getByRole("button", { name: "Настроить" })
    .click();
  const setup = page.getByTestId("accounts-quick-setup");
  await setup.getByLabel("Сколько сейчас на счёте «Карта»").fill("5000");
  await setup.getByLabel("Сколько сейчас на счёте «Наличные»").fill("300");
  await setup.getByRole("button", { name: "Создать (2)" }).click();
  await expect(setup).toBeHidden();

  for (let attempt = 1; attempt <= 4; attempt++) {
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Быстрое добавление операции" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Перевод", exact: true }).click();
    await expect(dialog.locator("#fab-to-account")).toContainText("Наличные");
    await expect(dialog.locator("#fab-rate")).toHaveCount(0);
    await dialog.locator("#fab-amount").fill("100");
    if (attempt < 4) {
      await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
      await expect(dialog).toBeHidden();
    }
    const session = await context.newCDPSession(page);
    const crashed = page.waitForEvent("crash");
    void session.send("Page.crash").catch(() => undefined);
    await crashed;
    await page.close();
    page = await context.newPage();
    await page.goto("/accounts");
    await page.getByText("По типам счетов", { exact: true }).click();
    const posted = Math.min(3, attempt);
    await expect(
      page.getByRole("link", { name: new RegExp("^Дебетовая карта 4\\s?" + (1000 - 100 * posted)) })
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: new RegExp("^Наличные " + (300 + 100 * posted)) })
    ).toBeVisible();
  }
});
