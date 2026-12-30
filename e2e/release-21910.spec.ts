import { expect, test } from "@playwright/test";
import { openSettled, seedExampleData } from "./helpers";

test("Ctrl+K follows the active result and opens the exact operation", async ({ page }) => {
  test.setTimeout(90000);
  await seedExampleData(page);
  await openSettled(page, "/");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox").filter({ visible: true }).last();
  for (let i = 0; i < 13; i++) await search.press("ArrowDown");
  await expect(page.locator("#command-results [aria-selected=true]")).toBeInViewport();
  await page.keyboard.press("Escape");
  for (const amount of [321, 654]) {
    await page.keyboard.press("Alt+n");
    await page.locator("#fab-amount").fill(String(amount));
    await page.locator("#fab-description").fill("Сверка поиска");
    await page.getByRole("dialog").getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  await page.keyboard.press("Control+k");
  await search.fill("Сверка поиска");
  await page.getByRole("option").filter({ hasText: "321" }).click();
  await expect(page.locator('[name=amount]:visible').first()).toHaveValue(/^321(?:\.0+)?$/);
  await page.getByRole("button", { name: "Повторить сегодня" }).click();
  await expect(page.locator("#fab-amount")).toHaveValue("321");
  await expect(page.locator("#fab-description")).toHaveValue("Сверка поиска");
});

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const width of [320, 360]) {
    test("amount remains readable with 150% text at " + width, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await seedExampleData(page);
      await openSettled(page, "/");
      await page.addStyleTag({ content: "html {font-size:150%!important}" });
      const daily = page.getByTestId("daily-allowance").getByRole("button").first();
      await expect(daily).toBeVisible();
      expect(await daily.evaluate(button => {
        const label = button.querySelector("span.flex-1")!;
        const amount = button.querySelector(".tabular-nums")!;
        return amount.getBoundingClientRect().top >= label.getBoundingClientRect().bottom;
      })).toBe(true);
      await page.evaluate(() => window.dispatchEvent(new Event("quick-add-open")));
      const input = page.locator("#fab-amount");
      await input.fill("123456.78");
      await expect(input).toHaveValue("123456.78");
      expect(await input.evaluate(el => {
        const css = getComputedStyle(el);
        return el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      })).toBeGreaterThan(115);
      await page.locator("#fab-currency").tap();
      await page.getByRole("option", {name: "EUR", exact: true}).tap();
      await expect(input).toHaveValue("123456.78");
    });
  }
});
