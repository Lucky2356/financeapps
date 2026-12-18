import { fakeExchange } from "./fake-exchange";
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
const sizes = [[320, 568], [390, 844], [430, 932], [1366, 768]] as const;
test.skip(process.env.MOBILE_AUDIT !== "1", "Run only in the visual audit");


for (const [width, height] of sizes) {
  test.describe(String(width), () => {
  test.use({ hasTouch: width < 768, isMobile: width < 768, deviceScaleFactor: 1 });
  for (const theme of ["light", "dark"] as const) {
    test(`${width} ${theme}`, async ({ page }) => {
      test.setTimeout(300_000);
      const dir = `mobile-audit/${width}-${theme}`;
      mkdirSync(dir, { recursive: true });
      const entries: string[] = [];
      const viewport = { width, height };
      await page.setViewportSize(viewport);
      await fakeExchange(page);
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
        expect(new URL(page.url()).pathname.replace(/\/$/, "") || "/").toBe(route);
        if (route === "/transactions" && width < 768) {
          const first = page.getByTestId("tx-card").first();
          await expect(first).toBeVisible();
          const rect = await first.boundingBox();
          expect.soft(rect!.y + rect!.height, "first operation clears navigation").toBeLessThanOrEqual(height-76);
        }
        if (route === "/reports") await expect(page.getByTestId("year-selected")).toBeVisible();
        await shot(route.slice(1).replace("/", "-") || "home", width === 390 || width === 1366);
        if (route === "/reports") {
          await page.getByTestId("year-chart").locator("button:enabled").first().click();
          await page.getByTestId("year-selected").evaluate(el => el.scrollIntoView({ block: "center" }));
          await shot("year-detail");
        }
      }
      await openSettled(page, "/transactions?period=all");
      const view = page.getByRole("radiogroup",{ name:"Вид" });
      await view.getByText("Сводка").click();
      await expect(page.getByTestId("month-summary").getByTestId("stat-grid")).toBeVisible();
      await shot("month");
      await view.getByText("Список").click();
      await expect(page.getByTestId("tx-filters")).toBeVisible();
      if (width < 768) await page.locator(".ledger-toggle").click();
      if (width >= 768) await page.getByTestId("tx-period-toggle").click();
      await shot("expanded-filters"); if (width < 768) await page.locator(".ledger-toggle").click();
      if (width >= 768) await page.getByTestId("tx-period-toggle").click();
      if(width < 768) {
      await page.getByTestId("tx-card").first().scrollIntoViewIfNeeded();
      await page.getByTestId("tx-card").first().evaluate(el => el.scrollIntoView({ block: "center" }));
      await shot("ledger");
      await page.getByRole("button",{name:"Действия с операцией"}).first().click();
      await shot("actions");
      await page.keyboard.press("Escape");
      const nav = page.locator('[data-testid=hub-tabs][data-surface=mobile]');
      await expect(page.getByRole("button",{name:"Все разделы"})).toHaveCount(0);
      await nav.getByRole("link",{name:"Данные"}).scrollIntoViewIfNeeded();
      await shot("sections");
      await nav.getByRole("link",{name:"Данные"}).click();
      await expect(page).toHaveURL(/\/import\/?$/);
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.getByRole("button",{name:"Скачать копию"})).toBeVisible();
      }
      await openSettled(page, "/investments");
      await page.getByRole("button", { name: "Добавить бумагу" }).click();
      await shot("investment-add");
      const buy = page.getByRole("dialog");
      await buy.getByRole("textbox").first().fill("GAZP");
      await buy.getByRole("button",{name:/GAZP/}).first().click();
      await buy.locator("input[type=date]").first().fill("2026-01-10");
      await buy.locator("input[type=number]").nth(0).fill("10");
      await buy.locator("input[type=number]").nth(1).fill("100");
      const source = buy.locator("#buy-account");
      await expect(source).toHaveValue("");
      await source.selectOption({index:1});
      const confirm = buy.locator("input[name=confirmedCost]");
      await expect(confirm).not.toBeChecked();
      await confirm.check();
      await buy.locator("input[type=number]").nth(1).fill("101");
      await expect(confirm).not.toBeChecked();
      await buy.locator("input[type=number]").nth(1).fill("100");
      await confirm.check();
      await confirm.evaluate(el=>el.scrollIntoView({block:"center"}));
      await shot("first-buy");
      await buy.getByRole("button",{name:"Сохранить и списать"}).click();
      await expect(buy).toBeHidden({timeout:30000});
      const holding = width >= 768 ? page.getByRole("table").getByText("GAZP",{exact:true}).first() : page.getByTestId("holding-average").filter({hasText:/10 шт\. · средняя 100/}).filter({visible:true}).first();
      await expect(holding).toBeVisible({timeout:30000});
      await expect(page.locator("#portfolio-holdings")).toBeVisible();
      await holding.scrollIntoViewIfNeeded();
      await shot("portfolio");
      await page.getByTestId("section-tabs").getByRole("button",{name:"Анализ"}).click();
      await expect(page.getByTestId("stat-grid").first()).toBeVisible();
      await shot("portfolio-analysis");
      await openSettled(page,"/investments");
      const history=page.getByTestId("purchase-debits");
      await history.locator("summary").first().click();
      await expect(history).toContainText(/1\s*000/);
      await history.locator("details summary").first().click();
      await history.scrollIntoViewIfNeeded();
      await shot("debit-history");
      await history.getByRole("button",{name:/Вернуть деньги/}).first().click();
      await expect(history).toContainText("Деньги возвращены",{timeout:30000});
      await openSettled(page, "/");
      await expect(page.getByTestId("stat-skeleton").first()).toBeHidden({ timeout: 35000 });
      await page.waitForTimeout(700);
      await page.evaluate(() => window.scrollBy(0, innerHeight * 0.75));
      await shot("home-scroll");
      await page.getByTestId("breakdown-card").filter({hasText:"Расходы по категориям"}).getByTestId("breakdown-legend").locator("button:enabled").first().click();
      const journal = page.getByRole("link",{name:/Открыть операции/});
      await expect(journal).toBeVisible();
      await shot("category-details");
      await journal.click();
      await expect(page).toHaveURL(/transactions.*category/i);
      await shot("category-journal");
      await openSettled(page, "/settings");
      await page.getByRole("searchbox").fill("тема");
      await shot("settings-search");
      for (const section of ["general", "finance", "sync", "security", "about"]) {
        await openSettled(page, "/settings?section=" + section);
        await shot("settings-" + section);
      }
      await openSettled(page, "/");
      const plus = page.getByRole("button", { name: "Быстрое добавление операции" });
      await plus.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Сумма").fill("1234");
      await shot("add");
      await page.setViewportSize({ width, height: Math.round(height * 0.62) });
      await shot("add-short");
      await page.setViewportSize(viewport);
      await page.waitForTimeout(400);
      await dialog.getByLabel("Категория").click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await shot("categories-open");
      await page.keyboard.press("Escape");
      const save = dialog.locator("button[type=submit]").last();
      await save.scrollIntoViewIfNeeded();
      await shot("add-bottom");
      await dialog.getByRole("button", { name: "Перевод", exact: true }).click();
      if (!await dialog.locator("#fab-description").isVisible())
        await dialog.getByRole("button", {name:/Описание и теги/}).click();
      await dialog.locator("#fab-description").scrollIntoViewIfNeeded();
      await save.scrollIntoViewIfNeeded();
      await shot("transfer-description");
      await openSettled(page, "/transactions?period=all");
      if (width < 768) {
      await page.locator('[data-testid=tx-card] button[aria-label="Изменить"]').first().tap({ timeout: 6000 });
      await expect(page.getByRole("dialog").first()).toBeVisible();
      await shot("edit");
      }
      await openSettled(page,"/debts");
      await page.getByRole("button", {name:"Добавить долг"}).first().click();
      await dialog.locator('[name=name]').fill("Кредит");
      await dialog.locator('[name=balance]').fill("30000");
      await dialog.getByRole("button",{name:"+ Новая",exact:true}).click();
      await page.locator("#qc-category-name").fill("Взносы");
      await page.locator("form:has(#qc-category-name) button[type=submit]").click();
      await expect(dialog.locator('select[name=paymentCategoryId] option:checked')).toContainText("Взносы");
      await dialog.locator('select[name=paymentCategoryId]').scrollIntoViewIfNeeded();
      await shot("debt-form");
      await dialog.getByRole("button", {name:"Сохранить"}).click();
      await expect(dialog).toBeHidden();
      await plus.click();
      await dialog.getByLabel("Сумма").fill("1234");
      await dialog.getByLabel("Категория").click();
      await page.getByRole("option",{name:"Взносы"}).first().click();
      await expect(dialog.locator('select[name=paymentLink] option:checked')).toContainText("Кредит");
      await shot("repayment");
      await dialog.locator('button[type=submit]').last().click();
      await expect(dialog).toBeHidden();
      await openSettled(page,"/debts");
      await expect(page.locator("main")).toContainText(/28\s*766/);
      await shot("after-payment");
      await page.getByRole("link",{name:/Операции по долгу/}).first().click();
      await expect(page).toHaveURL(/liabilityId=/);
      await expect(page.locator("main")).toContainText(/1\s*234/);
      await shot("history");
      const startContribution = async () => {
        await plus.click();
        await dialog.getByLabel("Сумма").fill("111");
        await dialog.getByLabel("Категория").click();
        await page.getByRole("option",{name:"Взносы"}).first().click();
      };
      const link = dialog.locator('select[name=paymentLink]');
      await openSettled(page,"/debts");
      await startContribution();
      await link.selectOption("none");
      await expect(link).toHaveValue("none");
      await save.click();
      await expect(dialog).toBeHidden();
      await openSettled(page,"/debts");
      await expect(page.locator("main")).toContainText(/28\s*766/);
      await page.getByRole("button",{name:"Добавить долг"}).first().click();
      await dialog.locator('[name=name]').fill("Ноутбук");
      await dialog.locator('[name=balance]').fill("7000");
      await dialog.locator('select[name=paymentCategoryId]').selectOption({label:"Взносы"});
      await dialog.getByRole("button", {name:"Сохранить"}).click();
      await expect(dialog).toBeHidden();
      await startContribution();
      await expect(link).toHaveValue("");
      await expect(link).toHaveJSProperty("required",true);
      await shot("two-debts");
      await link.selectOption({index:await link.locator('option').evaluateAll(options=>options.findIndex(o=>o.textContent?.includes("Ноутбук")))});
      await save.click();
      await expect(dialog).toBeHidden();
      await openSettled(page,"/debts");
      await expect(page.locator("main")).toContainText(/28\s*766/);
      await expect(page.locator("main")).toContainText(/6\s*889/);
    });
  }
  });
}
