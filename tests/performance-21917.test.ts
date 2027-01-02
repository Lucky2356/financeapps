// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { previewWorkbook } from "@/lib/sheet/workbook-preview";
import { bitmapOptions } from "@/lib/photos/compress";
import { serializeBook } from "@/lib/storage/EncryptingStorageAdapter";

describe("large inputs", () => {
  it("preserves every transaction and nested value across serialization boundaries", async () => {
    const book = { schemaVersion: 4, title: 'a"b', transactions: Array.from({length: 10001}, (_, n) =>
      ({ n, tags: [n, null], amount: n / 100, optional: undefined })) };
    expect(JSON.parse(await serializeBook(book))).toEqual(JSON.parse(JSON.stringify(book)));
  });
  it("requests decoder resizing before drawing a large photo", () => {
    const jpeg = new Uint8Array([255,216,255,225,0,2,255,194,0,17,8,12,0,16,0,3]);
    expect(bitmapOptions(jpeg).resizeWidth).toBe(1280);
    expect(bitmapOptions(jpeg.slice(0,8)).resizeWidth).toBeUndefined();
  });
  it("can preview and read only the second worksheet of a large workbook", async () => {
    const sheet = (n: number) => strToU8(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>${n}</v></c></row></sheetData></worksheet>`);
    const bytes = zipSync({
      "xl/workbook.xml": strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="1" r:id="rId1"/><sheet name="B" sheetId="2" r:id="rId2"/></sheets></workbook>'),
      "xl/_rels/workbook.xml.rels": strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>'),
      // Loading every worksheet would fail on the unrelated first sheet.
      "xl/worksheets/sheet1.xml": strToU8("<invalid"), "xl/worksheets/sheet2.xml": sheet(42),
      "xl/media/test.png": new Uint8Array(1024 * 1024)
    }, {level: 0});
    const preview = previewWorkbook(Uint8Array.from(bytes).buffer)!;
    expect(preview.names).toEqual(["A", "B"]);
    expect(() => preview.select(-1)).toThrow("unsupported");
    const selected = preview.select(1);
    expect(selected).toHaveLength(1);
    expect(selected[0].grid).toEqual([["42"]]);
  });
});
