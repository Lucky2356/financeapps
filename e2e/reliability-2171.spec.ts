import { expect, test, type Page } from "@playwright/test";
import { fakeExchange } from "./fake-exchange";
import { seedExampleData, openSettled } from "./helpers";

test("two windows cannot overwrite each other's confirmed expenses", async ({ page, context }) => {
  test.setTimeout(100_000);
  await seedExampleData(page);
  await openSettled(page, "/");
  const other = await context.newPage();
  await openSettled(other, "/");
  async function record(tab: Page, amount: string) {
    await tab.bringToFront();
    await tab.getByRole("button", { name: "Быстрое добавление операции" }).first().click();
    const dialog = tab.getByRole("dialog");
    await dialog.locator("#fab-amount").fill(amount);
    await dialog.locator("#fab-description").fill("Окна-" + amount);
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await record(page, "170");
  await record(other, "230");
  await openSettled(page, "/transactions?period=all&q=Окна-");
  for (const amount of ["170", "230"])
    await expect(page.locator("main")).toContainText("Окна-" + amount);
  await expect(page.locator("main")).toContainText(/400\s*₽/);
});

for (const width of [390, 1280]) {
  test("calendar privacy and investment debit precision at " + width, async ({ page }) => {
    test.setTimeout(100_000);
    await fakeExchange(page);
    await page.setViewportSize({ width, height: 844 });
    await seedExampleData(page);
    await openSettled(page, "/transactions?view=calendar");
    const values = page
      .getByTestId("transactions-calendar")
      .locator("button[aria-pressed] span.tabular-nums");
    const eye = page.locator('[data-testid="amounts-toggle"]:visible').first();
    await expect(values.first()).toHaveText(/\d/);
    const original = await values.allTextContents();
    await eye.click();
    await expect(values).toHaveText(original.map(() => "••••"));
    await eye.click();
    await expect(values).toHaveText(original);
    await openSettled(page, "/investments");
    await page.getByRole("button", { name: "Добавить бумагу" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").first().fill("GAZP");
    await dialog.getByRole("button", { name: /GAZP/ }).first().click();
    await dialog.locator("input[type=date]").first().fill("2026-01-10");
    const inputs = dialog.locator("input[type=number]");
    await inputs.nth(0).fill("10");
    await inputs.nth(1).fill("100.49");
    await dialog.locator("#buy-account").selectOption({ index: 1 });
    const confirm = dialog.locator("input[name=confirmedCost]");
    await expect(confirm).toHaveValue("1004.9");
    await expect(confirm.locator("..")).toContainText(/1\s?004,90\s?₽/);
  });
}
