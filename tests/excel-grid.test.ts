// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { excelFormula, readExcelGrid } from "@/lib/sheet/excel-grid";
import { evaluateFreeGrid } from "@/lib/sheet/free-grid";
import { freeValue } from "@/lib/api/local/sheets";

describe("editable Excel import", () => {
  it("copies shared references without moving anchored axes", () => {
    expect(excelFormula("SUM(C3:D3)+$A3+B$1+$C$2", 1, 1, "D4")).toBe("=SUM(D4:E4)+$A4+C$1+$C$2");
    expect(() => excelFormula("Other!A1", 0, 0, "B2")).toThrow("unsupported:B2");
  });
  it("keeps coordinates, formula dependencies and ignores trailing formatted rows", () => {
    const bytes = zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook xmlns:r="r"><sheet name="Budget" r:id="r1"/></workbook>'
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      "xl/worksheets/sheet1.xml": strToU8(`<worksheet>
     <c r="B3"><v>8</v></c><c r="C3"><v>3</v></c><c r="D3"><f t="shared" si="1">SUM(B3:C3)</f><v>11</v></c>
     <c r="B4"><f>D3</f><v>11</v></c><c r="C4"><v>1</v></c><c r="D4"><f t="shared" si="1"/><v>12</v></c>
     <c r="A5000" s="1"/></worksheet>`)
    });
    const [book] = readExcelGrid(Uint8Array.from(bytes).buffer);
    expect(book.grid).toHaveLength(4);
    expect(book.formulas).toBe(3);
    expect(book.differences).toBe(0);
    expect(book.grid[3][3]).toBe("=SUM(B4:C4)");
    const cells = new Map<string, string>();
    book.grid.forEach((row, r) => row.forEach((v, c) => cells.set(r + "|" + c, v)));
    cells.set("2|1", "100");
    expect(evaluateFreeGrid(cells, freeValue).get("3|3")?.value).toBe(104);
  });
});
