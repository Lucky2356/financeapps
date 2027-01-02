import { test, expect } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { openSettled, seedExampleData } from "./helpers";
import { buildXlsx } from "./xlsx";

test("Excel copy recalculates in both views without replacing the budget", async ({ page }) => {
  test.setTimeout(100000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await seedExampleData(page);
  await openSettled(page, "/sheet");
  const files = unzipSync(
    buildXlsx([
      {
        name: "Example",
        rows: [
          ["Month", "Income", "Food", "Total"],
          ["01.04.2026", 100, 11, 89]
        ]
      }
    ])
  );
  const path = "xl/worksheets/sheet1.xml";
  files[path] = strToU8(strFromU8(files[path]).replace("<v>89</v>", "<f>B2-C2</f><v>89</v>"));
  await page.getByTestId("excel-open").click();
  const dialog = page.getByTestId("excel-preview");
  await dialog.locator("input[type=file]").setInputFiles({
    name: "example.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(zipSync(files))
  });
  await dialog.getByRole("button", { name: "Добавить листы" }).click();
  await expect(page.getByTestId("sheet-tab")).toHaveCount(2);
  await expect(page.locator('[data-cell="D2"]')).toHaveText("89");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByTestId("month-C2").click();
  await page.getByRole("dialog").getByRole("textbox").fill("20");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByTestId("month-D2")).toContainText("80");
  await page.getByText("Вся таблица", { exact: true }).click();
  await page.locator('[data-cell="D2"]').click();
  await expect(page.getByTestId("free-formula-bar")).toHaveValue("=B2-C2");
  await page.getByTestId("sheet-tab").first().click();
  await expect(page.getByTestId("sheet-empty")).toBeVisible();
  await page.getByTestId("sheet-tab").last().click();
  await expect(page.getByTestId("month-D2")).toContainText("80");
});

test("select a worksheet without evaluating an unrelated unsupported formula", async ({page}) => {
  await seedExampleData(page);
  await openSettled(page, "/sheet");
  const files = unzipSync(buildXlsx([
    { name: "Skip", rows: [[1]] },
    { name: "Selected", rows: [["A","B"],[3,42]] }
  ]));
  const path = "xl/worksheets/sheet1.xml";
  files[path] = strToU8(strFromU8(files[path]).replace("<v>1</v>", "<f>UNKNOWN(1)</f><v>1</v>"));
  await page.getByTestId("excel-open").click();
  const dialog = page.getByTestId("excel-preview");
  await dialog.locator("input[type=file]").setInputFiles({
    name: "choice.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(zipSync(files))
  });
  await dialog.getByRole("combobox").selectOption({ label: "Selected" });
  await dialog.getByRole("button", { name: "Добавить листы" }).click();
  await expect(page.getByTestId("sheet-tab")).toHaveCount(2);
  await expect(page.locator('[data-cell="B2"]')).toHaveText("42");
});

test("import a single non-budget sheet from the budget dialog", async ({page}) => {
  await seedExampleData(page);
  await openSettled(page, "/sheet");
  await page.getByRole("button", {name: "Перенести суммы в бюджет"}).click();
  const dialog = page.getByTestId("sheet-import");
  await dialog.locator("input[type=file]").setInputFiles({
    name: "single.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(buildXlsx([{name: "Single", rows: [["Name","Amount"],["ABC",123]]}]))
  });
  await dialog.getByTestId("workbook-import-run").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("sheet-tab").filter({hasText: "Single"})).toHaveCount(1);
});

test("budget import keeps monthly formulas without cached values and omits hidden tabs", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await seedExampleData(page);
  await openSettled(page, "/sheet");
  const files = unzipSync(buildXlsx([
    { name: "Private", rows: [[500]] },
    { name: "Monthly", rows: [["Month", "Income", "Total"], ["01.04.2026", 10, 20]] }
  ]));
  const book = "xl/workbook.xml";
  files[book] = strToU8(strFromU8(files[book]).replace('name="Private"', 'name="Private" state="veryHidden"'));
  const sheet = "xl/worksheets/sheet2.xml";
  files[sheet] = strToU8(strFromU8(files[sheet]).replace("<v>20</v>", "<f>B2*2</f>"));
  await page.getByRole("button", { name: "Перенести суммы в бюджет" }).click();
  const dialog = page.getByTestId("sheet-import");
  await dialog.locator("input[type=file]").setInputFiles({
    name: "budget.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(zipSync(files))
  });
  const whole = dialog.getByTestId("workbook-import");
  await expect(whole).toContainText("Monthly");
  await expect(whole).not.toContainText("Private");
  await whole.getByTestId("workbook-import-run").click();
  await expect(dialog).toBeHidden();
  await page.getByTestId("sheet-tab").filter({ hasText: "Monthly" }).click();
  const total = page.locator('td[data-cell="C2"]');
  await expect(total).toHaveText("20");
  await total.click();
  await expect(page.getByTestId("free-formula-bar")).toHaveValue("=B2*2");
});

test("budget sheet chooser survives a broken sibling on a phone", async ({page}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await seedExampleData(page);
  await openSettled(page, "/sheet");
  const files = unzipSync(buildXlsx([
    { name: "Good", rows: [[10]] },
    { name: "Broken", rows: [[3, 9]] }
  ]));
  const path = "xl/worksheets/sheet2.xml";
  files[path] = strToU8(strFromU8(files[path]).replace("<v>9</v>", "<f>A1^2</f>"));
  await page.getByRole("button", { name: "Перенести суммы в бюджет" }).click();
  const dialog = page.getByTestId("sheet-import");
  await dialog.locator("input[type=file]").setInputFiles({
    name: "small.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(zipSync(files))
  });
  const choose = dialog.getByTestId("budget-sheet-picker");
  await choose.click();
  await page.getByRole("option", {name: "Все листы"}).click();
  await expect(dialog.getByRole("alert")).toContainText("Broken · B1");
  await choose.click();
  await page.getByRole("option", {name: "Good"}).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByTestId("workbook-import-run").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("sheet-tab").filter({hasText: "Good"})).toHaveCount(1);
});
