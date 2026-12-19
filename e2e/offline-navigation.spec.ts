import { expect, test, type Page } from "@playwright/test";
import { openSettled, seedExampleData } from "./helpers";

// Exercise real links, not page.goto for each destination. Neither an HTTP
// host nor the WebView should have to serve a route response after launch.
async function start(page: Page) {
  const unexpected: string[] = [];
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== "localhost") return route.abort();
    if (request.method() === "HEAD" || url.pathname.endsWith(".txt")) {
      unexpected.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await seedExampleData(page);
  await openSettled(page, "/");
  await page.evaluate(() => {
    document.documentElement.dataset.session = "initial";
  });
  return unexpected;
}

async function go(page: Page, selector: string, path: string, touch = false) {
  const link = page.locator(selector + ' a[href="' + path + '"]:visible').first();
  if (touch) await link.tap();
  else await link.click();
  await expect(page).toHaveURL((url) => url.pathname === path);
  await expect(page.locator("html")).toHaveAttribute("data-session", "initial");
  await expect(page.locator("main")).toBeVisible();
  await expect(link).toHaveAttribute("aria-current", "page");
}

test("ПК: после плюса работают все разделы, вкладки и возврат назад", async ({ page }) => {
  test.setTimeout(120000);
  const requests = await start(page);
  await page.getByRole("button", { name: "Быстрое добавление операции" }).click();
  await expect(page.locator("#fab-amount")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const sidebar = "aside nav";
  const strip = '[data-surface="desktop"]';
  for (const path of [
    "/transactions",
    "/debts",
    "/import",
    "/accounts",
    "/categories",
    "/budgets",
    "/goals",
    "/sheet",
    "/recurring",
    "/subscriptions",
    "/cashback",
    "/trips",
    "/what-if",
    "/family",
    "/deductions",
    "/plan",
    "/analytics",
    "/forecast",
    "/reports",
    "/investments",
    "/settings",
    "/"
  ]) {
    const parent = (await page.locator(sidebar + ' a[href="' + path + '"]').count())
      ? sidebar
      : strip;
    await go(page, parent, path);
    if (path === "/reports") {
      await page.getByTestId("month-report-link").click();
      await expect(page).toHaveURL(/\/reports\/month/);
      await expect(page).toHaveTitle(/Отчёт за месяц/);
      await expect(page.locator('aside nav a[aria-current="page"]')).toHaveAttribute(
        "href",
        "/plan"
      );
      await page.locator('main a[href="/reports"]').first().click();
      await expect(page).toHaveURL(/\/reports$/);
    }
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.locator("html")).toHaveAttribute("data-session", "initial");
  expect(requests).toEqual([]);
});

test.describe("Android", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("по касанию открываются нижнее меню и вкладки, при повороте видна активная", async ({
    page
  }) => {
    test.setTimeout(90000);
    const requests = await start(page);
    const strip = '[data-surface="mobile"]';
    await go(page, "nav", "/transactions", true);
    await go(page, strip, "/reports", true);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('[data-surface="desktop"] a[aria-current]')).toBeInViewport();
    await page.setViewportSize({ width: 360, height: 720 });
    await expect(page.locator(strip + " a[aria-current]")).toBeInViewport();
    await go(page, "nav", "/budgets", true);
    await go(page, strip, "/goals", true);
    await go(page, "nav", "/investments", true);
    await go(page, "nav", "/", true);
    await page.locator('header a[href="/settings"]:visible').first().tap();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.locator("html")).toHaveAttribute("data-session", "initial");
    expect(requests).toEqual([]);
  });
});
