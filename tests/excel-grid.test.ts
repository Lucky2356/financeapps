// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { excelFormula, readExcelGrid } from "@/lib/sheet/excel-grid";
import { evaluateFreeGrid } from "@/lib/sheet/free-grid";
import { freeValue } from "@/lib/api/local/sheets";

describe("editable Excel import", () => {
  it("reports the sheet and both addresses of a circular reference", () => {
    const bytes = zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook xmlns:r="r"><sheet name="Rates" r:id="r1"/></workbook>'
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<worksheet><c r="A1"><f>B1</f></c><c r="B1"><f>A1</f></c></worksheet>'
      )
    });
    expect(() => readExcelGrid(Uint8Array.from(bytes).buffer)).toThrow(
      /cycle:Rates · (A1, B1|B1, A1)/
    );
  });
  it("checks a synthetic book of 80 formulas, including missing and stale saved results", () => {
    const formulas = Array.from(
      { length: 80 },
      (_, i) =>
        `<c r="C${i + 1}"><f>$A$1*$B$1</f>${i === 0 ? "" : `<v>${i === 1 ? 8000 : 7500}</v>`}</c>`
    ).join("");
    const bytes = zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook xmlns:r="r"><sheet name="Rates" r:id="r1"/></workbook>'
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet><c r="A1"><v>0.075</v></c><c r="B1"><v>100000</v></c>${formulas}</worksheet>`
      )
    });
    const [book] = readExcelGrid(Uint8Array.from(bytes).buffer);
    expect(book).toMatchObject({
      formulas: 80,
      compared: 79,
      differences: 1,
      mismatches: [{ address: "C2", expected: 8000, actual: 7500 }]
    });
  });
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
