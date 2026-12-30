import { test, expect } from "@playwright/test";
import { openSettled, seedExampleData } from "./helpers";

test.use({ viewport: { width: 320, height: 800 }, contextOptions: { reducedMotion: "reduce" } });

test("large text keeps dates, categories and the amount legible", async ({ page }) => {
  await seedExampleData(page);
  for (const route of ["/transactions", "/plan", "/analytics"]) {
    await openSettled(page, route);
    // Density sync removes legacy inline sizing during startup. Simulate
    // enlarged text with a stylesheet so later preference reads keep it.
    await page.addStyleTag({ content: "html { font-size: 150% !important }" });
    await expect(page.locator("html")).toHaveCSS("font-size", "24px");
    const content = page.locator(
      route === "/transactions"
        ? '[data-testid="tx-card"] button > p:first-of-type'
        : route === "/plan"
          ? '[data-testid="plan-mobile"] p.capitalize'
          : '[data-testid="stat-grid"] p'
    );
    await expect(content.first()).toBeVisible();
    expect(
      await content.evaluateAll((nodes) =>
        nodes
          .filter(
            (node) =>
              node.clientWidth &&
              (node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > node.clientHeight + 2)
          )
          .map((node) => node.textContent)
      )
    ).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320
    );
  }
});

test("privacy mode also hides and restores cashflow axis labels", async ({ page }) => {
  await seedExampleData(page);
  await openSettled(page, "/analytics");
  const ticks = page.locator(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-label");
  await ticks.first().scrollIntoViewIfNeeded();
  await expect(ticks.first()).toHaveText(/\d/);
  const toggle = page.getByTestId("amounts-toggle").filter({ visible: true }).first();
  await toggle.click();
  await expect(ticks.first()).toHaveText("•••");
  await toggle.click();
  await expect(ticks.first()).toHaveText(/\d/);
});

test("the setup checklist stays legible at tablet width without changing the desktop preference", async ({
  page
}) => {
  await page.setViewportSize({ width: 768, height: 900 });
  // Seed already reloads the home page. Let the encrypted book finish opening
  // before changing font metrics instead of starting another navigation.
  await page.addInitScript(() => localStorage.removeItem("setup-checklist-dismissed-v1"));
  await page.route("https://www.cbr.ru/**", route => route.abort());
  await seedExampleData(page);
  await expect(page.getByTestId("setup-guide")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "150%", "important")
  );
  const sidebar = page.locator("aside[data-collapsed]");
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  const options = page.getByTestId("setup-guide").getByRole("button", { name: /Бюджет, цели/ });
  await expect(options).toHaveAttribute("aria-expanded", "false");
  await options.click();
  await expect(options).toHaveAttribute("aria-expanded", "true");
  const hint = page.getByText("По желанию: одни данные на телефоне и компьютере");
  await expect(hint).toBeVisible();
  expect(
    await hint.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.clientWidth > 150)
  ).toBe(true);
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
});

test("month controls and family names fit the card even at 150% on a narrow phone", async ({ page }) => {
  await seedExampleData(page);
  for (const route of ["/forecast", "/cashback", "/family"]) {
    await openSettled(page, route);
    await page.addStyleTag({ content: "html { font-size: 150% !important }" });
    const field = page.getByTestId("family-name");
    const control = route === "/family" ? field : page.getByRole("button", { name: "Следующий месяц" });
    await expect(control).toBeVisible();
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 0.99 });
    if (route === "/family") {
      await field.fill("Длинное имя участника семьи");
      await page.getByTestId("family-add").click();
      await expect(page.getByTestId("family-members")).toContainText("Длинное имя");
      await expect(page.getByTestId("family-month")).toBeVisible();
    } else {
      await control.click();
    }
  }
});
