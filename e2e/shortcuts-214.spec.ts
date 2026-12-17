import { expect, test } from "@playwright/test";
import { openSettled, seedExampleData } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("перевод начинается с выбранного счёта", async ({ page }) => {
  await seedExampleData(page);
  await openSettled(page, "/accounts");
  await page.getByRole("button", { name: "Перевести со счёта Наличные", exact: true }).click();
  await expect(page.locator("#fab-account")).toContainText("Наличные");
  await expect(page.locator("#fab-to-account")).toBeVisible();
  await expect(page.locator("#fab-amount")).toHaveValue("");
});

test("свайп открывает правку, прокрутка не открывает", async ({ page }) => {
  await seedExampleData(page);
  await openSettled(page, "/transactions");
  const row = page.getByTestId("tx-card").first();
  await expect(row).toBeVisible();
  const swipe = (dy: number) => row.evaluate((node, y) => {
    const dispatch = (type: string, x: number, dy: number) => {
      const touch = new Touch({ identifier: 1, target: node, clientX: x, clientY: 200 + dy });
      node.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true,
        touches: type === "touchend" ? [] : [touch], changedTouches: [touch] }));
    };
    dispatch("touchstart", 230, 0);
    dispatch("touchmove", 145, y);
    dispatch("touchend", 135, y);
  }, dy);
  await swipe(120);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await swipe(3);
  await expect(page.getByRole("dialog").locator('input[name="amount"]')).toBeVisible();
});
