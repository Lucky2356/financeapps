import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { openSettled, seedExampleData } from "./helpers";

const routes = [
  "/",
  "/accounts",
  "/analytics",
  "/budgets",
  "/cashback",
  "/categories",
  "/debts",
  "/deductions",
  "/family",
  "/forecast",
  "/goals",
  "/import",
  "/investments",
  "/plan",
  "/recurring",
  "/reports",
  "/reports/month",
  "/settings",
  "/sheet",
  "/subscriptions",
  "/transactions",
  "/trips",
  "/what-if"
];
const sizes = [[320, 568], [390, 844], [430, 932]] as const;
test.skip(process.env.MOBILE_AUDIT !== "1", "Run only in the visual audit");
test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

for (const [width, height] of sizes) {
  for (const theme of ["light", "dark"] as const) {
    test(`${width} ${theme}`, async ({ page }) => {
      test.setTimeout(300_000);
      const dir = `mobile-audit/${width}-${theme}`;
      mkdirSync(dir, { recursive: true });
      const entries: string[] = [];
      const viewport = { width, height };
      await page.setViewportSize(viewport);
      await seedExampleData(page);
      page.setDefaultTimeout(9000);
      await openSettled(page, "/settings?section=general");
      const skip = page.getByRole("button", { name: "Пропустить обучение" });
      if (await skip.isVisible()) await skip.click();
      await page.getByText(theme === "dark" ? "Тёмная" : "Светлая", { exact: true }).first().click();
      await page.waitForTimeout(1000);

      async function shot(name: string, full = false) {
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await expect(page.locator('[data-testid="stat-skeleton"]:visible').first()).toBeHidden({ timeout: 35000 });
        await page.waitForTimeout(650);
        await expect(page.locator("html")).toHaveClass(new RegExp("\\b" + theme + "\\b"));
        const info = await page.evaluate(() => ({
          path: location.pathname + location.search, width: innerWidth, height: innerHeight,
          overflow: document.documentElement.scrollWidth - innerWidth,
          contentHeight: document.documentElement.scrollHeight,
          scroll: scrollY
        }));
        await page.screenshot({ path: dir + "/" + name + ".png", animations: "disabled" });
        if (full) await page.screenshot({ path: dir + "/" + name + "-full.png", animations: "disabled", fullPage: true });
        entries.push(JSON.stringify({ name, ...info }));
        writeFileSync(dir + "/screens.json", "[\n" + entries.join(",\n") + "\n]");
        expect.soft(info.overflow, name).toBeLessThanOrEqual(1);
      }

      for (const route of routes) {
        await openSettled(page, route);
        if (route === "/import") await expect(page).toHaveURL(/settings.*section=data/);
        else expect(new URL(page.url()).pathname.replace(/\/$/, "") || "/").toBe(route);
        await shot(route.slice(1).replace("/", "-") || "home", width === 390);
      }
      await openSettled(page, "/transactions?period=all");
      await page.getByTestId("tx-card").first().scrollIntoViewIfNeeded();
      await page.getByTestId("tx-card").first().evaluate(el => el.scrollIntoView({ block: "center" }));
      await shot("ledger");
      await openSettled(page, "/");
      await expect(page.getByTestId("stat-skeleton").first()).toBeHidden({ timeout: 35000 });
      await page.waitForTimeout(700);
      await page.evaluate(() => window.scrollBy(0, innerHeight * 0.75));
      await shot("home-scroll");
      for (const section of ["general", "finance", "sync", "security", "about"]) {
        await openSettled(page, "/settings?section=" + section);
        await shot("settings-" + section);
      }
      await openSettled(page, "/");
      await page.getByRole("navigation").getByRole("button", { name: "Быстрое добавление операции" }).tap();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Сумма").fill("1234");
      await shot("add");
      await page.setViewportSize({ width, height: Math.round(height * 0.62) });
      await shot("add-short");
      await page.setViewportSize(viewport);
      await page.waitForTimeout(400);
      await dialog.getByLabel("Категория").tap();
      await expect(page.getByRole("listbox")).toBeVisible();
      await shot("categories-open");
      await page.keyboard.press("Escape");
      const save = dialog.locator("button[type=submit]").last();
      await save.scrollIntoViewIfNeeded();
      await shot("add-bottom");
      await openSettled(page, "/transactions?period=all");
      await page.locator('[data-testid=tx-card] button[aria-label="Изменить"]').first().tap({ timeout: 6000 });
      await expect(page.getByRole("dialog").first()).toBeVisible();
      await shot("edit");
    });
  }
}
