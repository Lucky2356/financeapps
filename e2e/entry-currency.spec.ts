import { expect, test } from "@playwright/test";
import { openSettled, seedExampleData } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("быстрый ввод и перевод с ручным курсом на телефоне", async ({ page }) => {
  test.setTimeout(90_000);
  await seedExampleData(page);
  await openSettled(page, "/accounts");
  await page.getByRole("button", { name: "Счет", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('[name="name"]').fill("USD Wallet");
  await dialog.getByRole("combobox").first().click();
  await page.getByRole("option", { name: /USD/ }).click();
  await dialog.locator("button[type=submit]").click();
  await expect(dialog).toBeHidden();
  await openSettled(page, "/transactions");
  await page.getByRole("button", { name: "Быстрое добавление операции" }).click();
  await dialog.locator("#fab-amount").fill("9500");
  const rate = dialog.locator("#fab-rate");
  await dialog.locator("#fab-account").click();
  await page.getByRole("option", { name: /RUB/ }).first().click();
  await dialog.locator("#fab-currency").click();
  await page.getByRole("option", { name: "EUR", exact: true }).click();
  await rate.fill("100");
  await expect(dialog).toContainText(/950.000,00 RUB/);
  await dialog.getByRole("button", { name: "Перевод", exact: true }).click();
  await dialog.locator("#fab-to-account").click();
  await page.getByRole("option", { name: /RUB/ }).first().click();
  await expect(rate).toHaveCount(0);
  await dialog.locator("#fab-to-account").click();
  await page.getByRole("option", { name: /USD Wallet/ }).click();
  await rate.fill("95,00");
  await expect(dialog).toContainText("100,00 USD");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Быстрое добавление операции" }).click();
  await expect(dialog.locator("#fab-to-account")).toContainText("USD Wallet");
  await expect(dialog).toContainText("100,00 USD");
  await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(dialog).toBeHidden();
  await openSettled(page, "/accounts");
  await expect(page.getByText("USD Wallet", { exact: true }).filter({ visible: true }).first())
    .toBeVisible();
  await expect(page.locator("div.rounded-xl").filter({ hasText: "USD Wallet" })
    .filter({ visible: true }).last()).toContainText(/100/);
});
