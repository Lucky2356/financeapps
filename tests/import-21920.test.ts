// @vitest-environment jsdom
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { expect, it } from "vitest";
import { buildXlsx } from "../e2e/xlsx";
import { buildPayload, checkTotals, planImport } from "@/lib/sheet/import";
import { previewWorkbook } from "@/lib/sheet/workbook-preview";
import { parseImportedAmount } from "@/services/import/CsvParsing";

it.each(["600.49", "599.99", "600.01", "599.51"])("preserves opening adjustment %s and flags a stale total", opening => {
  const plan = planImport([
    ["Месяц", "Остаток", "Доходы", "Итого"],
    ["01.12.2026", "100", "500", "600"],
    ["01.01.2027", opening, "100", "700"]
  ], []);
  const payload = buildPayload(plan);
  expect(payload.rows[1].values["1"]).toBe(opening);
  expect(checkTotals(plan, payload).mismatched).toHaveLength(1);
});

it.each(["1,50млнруб", "1.5 тысруб", "1.5 trillion USD", "1.5 миллионами", "1.2E+", "1e-", "1E", "1e+ USD", "100+/-"])("rejects ambiguous %s", value => {
  expect(parseImportedAmount(value)).toBeNull();
});

it.each([["1e-2 EUR", 0.01], ["1,20 евро", 1.2], ["1200 руб.", 1200], ["1e3 DR", -1000], ["100 AMD", 100]] as const)("reads %s", (value, amount) => {
  expect(parseImportedAmount(value)).toBe(amount);
});

it("selects a readable sheet in a small book with a broken sibling", () => {
  const files = unzipSync(buildXlsx([{ name: "Good", rows: [[10]] }, { name: "Other", rows: [[3, 9]] }]));
  const path = "xl/worksheets/sheet2.xml";
  files[path] = strToU8(strFromU8(files[path]).replace("<v>9</v>", "<f>A1^2</f>"));
  const preview = previewWorkbook(Uint8Array.from(zipSync(files)).buffer);
  expect(preview?.names).toEqual(["Good", "Other"]);
  expect(() => preview!.select(-1)).toThrow("unsupported:B1");
  expect(preview!.select(0)[0].grid).toEqual([["10"]]);
});
