// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { excelFormula, readExcelGrid } from "@/lib/sheet/excel-grid";
import { evaluateFreeGrid } from "@/lib/sheet/free-grid";
import { selectionStats } from "@/lib/sheet/free-selection";
import { freeValue, readFree } from "@/lib/api/local/sheets";

describe("editable Excel import", () => {
  function importCells(xml: string) {
    const bytes = zipSync({
      "xl/workbook.xml": strToU8('<workbook xmlns:r="r"><sheet name="A" r:id="r1"/></workbook>'),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      "xl/worksheets/sheet1.xml": strToU8("<worksheet>" + xml + "</worksheet>")
    });
    return readExcelGrid(Uint8Array.from(bytes).buffer)[0];
  }
  it("shifts real references but never the exponent in shared formulas, even without a cache", () => {
    const book = importCells(`
      <c r="A1"><f t="shared" si="1" ref="A1:A2">1E3</f></c>
      <c r="A2"><f t="shared" si="1"/></c>
      <c r="A3"><f>SUM(A1:A2)</f><v>2000</v></c>
      <c r="B1"><f t="shared" si="2">A1+1.25E3+1E-2</f><v>2250.01</v></c>
      <c r="B2"><f t="shared" si="2"/><v>2250.01</v></c>`);
    expect(book).toMatchObject({ compared: 3, differences: 0 });
    expect(book.grid[1]).toEqual(["=1E3", "=A2+1.25E3+1E-2"]);
    expect(excelFormula("1E3+E3+$E$3", 1, 1, "B2")).toBe("=1E3+F4+$E$3");
  });
  it("does not mistake the exponent of 1.E3 for a relative reference", () => {
    const book = importCells(`<c r="A1"><f t="shared" si="1">1.E3+E3</f><v>1002</v></c>
      <c r="A2"><f t="shared" si="1"/><v>1004</v></c>
      <c r="E3"><v>2</v></c><c r="E4"><v>4</v></c>`);
    expect(book).toMatchObject({ compared: 2, differences: 0 });
    expect(book.grid[1][0]).toBe("=1.E3+E4");
  });
  it("retains cents through addition, ranges and cancellation below the precision limit", () => {
    const large = 40000000000000;
    for (const sign of [1, -1]) {
      const base = large * sign;
      const book = importCells(`<c r="A1"><v>${base}</v></c>
        <c r="A2"><v>0.01</v></c><c r="A3"><v>0.01</v></c><c r="A4"><v>0.01</v></c>
        <c r="B1"><f>SUM(A1:A4)-A1</f><v>0.03</v></c>
        <c r="B2"><f>A1+0.01+0.01+0.01-A1</f><v>0.03</v></c>`);
      expect(book).toMatchObject({ compared: 2, differences: 0 });
      expect(freeValue(`=${base}+0.01+0.01+0.01-(${base})`).value).toBe(0.03);
      const inputs = new Map([base, 0.01, 0.01, 0.01, -base].map((n, r) => [r + "|0", String(n)]));
      expect(selectionStats({ top: 0, bottom: 4, left: 0, right: 0 }, evaluateFreeGrid(inputs, freeValue))?.sum).toBe(0.03);
    }
  });
  it("preserves products, percentages and fractions until the whole expression is evaluated", () => {
    const large = 40000000000000;
    for (const sign of [-1, 1]) {
      const base = large * sign;
      for (const term of ["0.1*0.1", "0.1/10", "0.1*10%", "1E-1*0.1", "0.005+0.005"]) {
        expect(freeValue(`=${base}+${term}+${term}+${term}-(${base})`).value).toBe(0.03);
      }
      const book = importCells(`<c r="A1"><v>${base}</v></c>
        <c r="A2"><f>0.1*0.1</f><v>0.01</v></c>
        <c r="A3"><f>0.1/10</f><v>0.01</v></c>
        <c r="A4"><f>0.1*10%</f><v>0.01</v></c>
        <c r="B1"><f>SUM(A1:A4)-A1</f><v>0.03</v></c>
        <c r="B2"><f>SUM(A1,0.005,0.005)-A1</f><v>0.01</v></c>
        <c r="B3"><f>AVERAGE(A1:A4)*4-A1</f><v>0.03</v></c>`);
      expect(book).toMatchObject({ compared: 6, differences: 0 });
    }
    expect(freeValue("=0.1*0.1").value).toBe(0.01);
    expect(freeValue("=40000000000000.005-40000000000000").value).toBe(0.005);
    const fractions = new Map([40000000000000, 0.005, 0.005, -40000000000000]
      .map((n, r) => [r + "|0", String(n)]));
    expect(selectionStats({ top: 0, bottom: 3, left: 0, right: 0 },
      evaluateFreeGrid(fractions, freeValue))?.sum).toBe(0.01);
    expect(freeValue("=ROUND(0.1*0.05;2)").value).toBe(0.01);
    expect(freeValue("=ROUND(-0.1*0.05;2)").value).toBe(-0.01);
    expect(freeValue("=0.0000001*0.0000001").value).toBe(1e-14);
  });
  it("matches an integer reference across decimal products and cancellations", () => {
    for (let i = -100; i <= 100; i++) {
      const cents = i * (i + 11);
      const formula = `=40000000000000+(${i}/10)*(${i + 11}/10)-40000000000000`;
      expect(freeValue(formula).value).toBe(cents === 0 ? 0 : cents / 100);
    }
  });
  it("keeps implicit legacy codes out of totals, while allowing explicit arithmetic", () => {
    for (const input of ["1E3-20", "2e3+2", "1.E3/2", "5E-1*4"]) {
      const cells = new Map([["0|0", input], ["1|0", "20"], ["2|0", "=SUM(A1:A2)"]]);
      const shown = evaluateFreeGrid(cells, freeValue);
      expect(shown.get("0|0")?.value).toBeNull();
      expect(shown.get("2|0")?.value).toBe(20);
      expect(freeValue("=" + input).value).not.toBeNull();
    }
  });
  it("compares 80 shared formulas with an independent integer-cent ledger", () => {
    const rows = Array.from({ length: 80 }, (_, i) => {
      const cents = BigInt((i - 40) * 12345);
      const expected = cents * BigInt(3) + BigInt(100000);
      const formula = i === 0 ? '<f t="shared" si="0" ref="B1:B80">A1*3+1E3</f>' : '<f t="shared" si="0"/>';
      return `<c r="A${i + 1}"><v>${Number(cents) / 100}</v></c>
        <c r="B${i + 1}">${formula}<v>${Number(expected) / 100}</v></c>`;
    });
    expect(importCells(rows.join(""))).toMatchObject({ formulas: 80, compared: 80, differences: 0 });
  });
  it("rejects lossy input and unsafe sums before they can replace a workbook", () => {
    for (const raw of ["1000000000000000.01", "1.00000000000000001E15", "9007199254740993"]) {
      expect(() => importCells(`<c r="A1"><v>${raw}</v></c>`)).toThrow("unsupported:A1");
      expect(() => importCells(`<c r="A1"><v>${raw}</v></c>`)).toThrow(
        expect.objectContaining({ name: "ExcelPrecisionError" })
      );
    }
    for (const formula of ["SUM(A1:A2)", "A1+A2", "A1+0.01", "A1+A2-A2", "SUM(A1,A2,-20)"]) {
      expect(() => importCells(`<c r="A1"><v>9007199254740991</v></c>
        <c r="A2"><v>20</v></c><c r="B1"><f>${formula}</f></c>`)).toThrow("unsupported:B1");
    }
    const book = importCells(`<c r="A1"><v>9007199254740971</v></c>
      <c r="A2"><v>20</v></c><c r="B1"><f>A1+A2</f><v>9007199254740990</v></c>`);
    expect(book.mismatches).toEqual([{ address: "B1", actual: 9007199254740991, expected: 9007199254740990 }]);
  });
  it("does not reinterpret untyped legacy codes until explicitly chosen", () => {
    const freeCells = ["1E3", "20", "=SUM(A1:A2)"].map((input, r) => ({
      id: "s|" + r + "|0", sheetId: "s", r, c: 0, input
    }));
    const read = () => readFree({ freeCells }, "s");
    expect(read().cells[2].value).toBe(20);
    expect(freeCells[0].input).toBe("1E3");
    freeCells[0].input = "=1E3";
    expect(read().cells[2].value).toBe(1020);
    freeCells[0].input = "'1E3";
    expect(read().cells[2].value).toBe(20);
  });
  it("includes large Excel numbers while keeping identifiers as text", () => {
    const read = (literal: string) => {
      const bytes = zipSync({
        "xl/workbook.xml": strToU8('<workbook xmlns:r="r"><sheet name="A" r:id="r1"/></workbook>'),
        "xl/_rels/workbook.xml.rels": strToU8(
          '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'
        ),
        "xl/worksheets/sheet1.xml": strToU8(`<worksheet>
          <c r="A1" t="n"><v>${literal}</v></c><c r="A2"><v>20</v></c>
          <c r="A3" t="str"><v>${literal}</v></c><c r="B1"><f>SUM(A1:A3)</f></c>
        </worksheet>`)
      });
      return readExcelGrid(Uint8Array.from(bytes).buffer)[0];
    };
    const cells = new Map<string, string>();
    read("1000000000000000").grid.forEach((row, r) =>
      row.forEach((v, c) => cells.set(r + "|" + c, v))
    );
    const values = evaluateFreeGrid(cells, freeValue);
    expect(values.get("0|1")?.value).toBe(1000000000000020);
    expect(values.get("2|0")?.value).toBeNull();
    expect(freeValue("1000000000000000").value).toBeNull();
    expect(() => read("9007199254740993")).toThrow("unsupported:A1");
    expect(() => read("1E-999")).toThrow("unsupported:A1");
  });
  it("includes scientific numbers in uncached totals and preserves explicit text", () => {
    const bytes = zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook xmlns:r="r"><sheet name="Rates" r:id="r1"/></workbook>'
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      "xl/worksheets/sheet1.xml": strToU8(`<worksheet>
        <c r="A1"><v>1.25E+4</v></c><c r="A2"><v>20</v></c>
        <c r="A3" t="str"><v>1.25E+4</v></c><c r="A4" t="n"><v>-5e-3</v></c>
        <c r="B1"><f>SUM(A1:A3)</f></c><c r="B2"><f>SUM((A1:A4))</f><v>12519.995</v></c>
      </worksheet>`)
    });
    const [book] = readExcelGrid(Uint8Array.from(bytes).buffer);
    expect(book).toMatchObject({ compared: 1, differences: 0 });
    const cells = new Map<string, string>();
    book.grid.forEach((row, r) => row.forEach((v, c) => cells.set(r + "|" + c, v)));
    const values = evaluateFreeGrid(cells, freeValue);
    expect(values.get("0|1")?.value).toBe(12520);
    expect(values.get("1|1")?.value).toBeCloseTo(12519.995, 9);
    expect(values.get("2|0")?.value).toBeNull();
    expect(freeValue("1E+999").error).toBe(true);
    expect(freeValue("1E-999").error).toBe(true);
  });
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
