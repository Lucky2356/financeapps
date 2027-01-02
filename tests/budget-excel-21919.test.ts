// @vitest-environment jsdom
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildXlsx } from "../e2e/xlsx";
import { previewWorkbook, readBudgetWorkbook } from "@/lib/sheet/workbook-preview";

function workbook(large: boolean) {
  const files = unzipSync(buildXlsx([
    { name: "One", rows: [[1]] },
    { name: "Secret", rows: [[100]] },
    { name: "Private", rows: [[200]] },
    { name: "Monthly", rows: [["Month", "Income", "Total"], ["01.04.2026", 10, 20, 30]] }
  ]));
  const book = "xl/workbook.xml";
  files[book] = strToU8(strFromU8(files[book])
    .replace('name="Secret"', 'name="Secret" state="hidden"')
    .replace('name="Private"', 'name="Private" state="veryHidden"'));
  const last = "xl/worksheets/sheet4.xml";
  files[last] = strToU8(strFromU8(files[last])
    .replace("<v>20</v>", "<f>B2*2</f><v>19</v>")
    .replace("<v>30</v>", "<f>C2+B2</f>"));
  if (large) files["xl/media/pad.png"] = new Uint8Array(1024 * 1024);
  return Uint8Array.from(zipSync(files, { level: 0 })).buffer;
}

describe("budget workbook", () => {
  it.each([false, true])("keeps live formulas and skips hidden sheets, preview %s", large => {
    const buffer = workbook(large);
    const preview = previewWorkbook(buffer);
    expect(preview?.names).toEqual(["One", "Monthly"]);
    const all = preview ? preview.select(-1) : readBudgetWorkbook(buffer);
    expect(all.map(s => s.name)).toEqual(["One", "Monthly"]);
    const selected = preview ? preview.select(1) : readBudgetWorkbook(buffer, 1);
    expect(selected).toEqual([all[1]]);
    expect(selected[0].formulas).toBe(2);
    expect(selected[0].differences).toBe(1);
    expect(selected[0].grid[1]).toEqual(["01.04.2026", "10", "=B2*2", "=C2+B2"]);
    expect(selected[0].amounts[1]).toEqual(["01.04.2026", "10", "20", "30"]);
  });
});
