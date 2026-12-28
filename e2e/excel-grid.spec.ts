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
