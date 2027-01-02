// Import a copy into an independent free sheet. Keep physical coordinates
// (including blank cells) so references still point at the same inputs.
import { strFromU8, unzipSync } from "fflate";
import { columnIndex, columnName, evaluateFreeGrid } from "@/lib/sheet/free-grid";
import { ambiguousNumber, freeValue, scientificLiteral } from "@/lib/api/local/sheets";
import { sheetNumber } from "@/lib/sheet/formula";

export type ExcelGrid = {
  name: string;
  kind: "free";
  grid: string[][];
  budgetValues?: string[][];
  formulas: number;
  differences: number;
  compared: number;
  mismatches: Array<{ address: string; expected: number; actual: number }>;
};
const MAX_BYTES = 16 * 1024 * 1024;
const all = (node: Document | Element, tag: string) =>
  Array.from(node.getElementsByTagNameNS("*", tag));
const attr = (node: Element, name: string) => node.getAttribute(name) ?? "";
function limit(): never {
  throw new Error("limit");
}
function unsupported(address = "", precision = false): never {
  const error = new Error("unsupported:" + address);
  if (precision) error.name = "ExcelPrecisionError";
  throw error;
}
const reference = /^([A-Z]{1,3})([1-9]\d*)$/;
function position(address: string) {
  const match = reference.exec(address);
  if (!match) return unsupported(address);
  const c = columnIndex(match[1]),
    r = Number(match[2]) - 1;
  if (c >= 200 || r >= 2000) limit();
  return { r, c };
}

// Excel stores the shared expression only on the anchor, remaining cells
// carry its index. Shift relative axes only. Never execute scripts or links.
export function excelFormula(raw: string, dr: number, dc: number, address: string) {
  if (raw.length > 499 || !/^[A-Za-z0-9$()+*/.,: %\-]+$/.test(raw) || /\d\s+\d/.test(raw))
    unsupported(address);
  const source = raw
    .toUpperCase()
    .replace(/,/g, ";")
    // A reference must start a token. The E3 of 1E3 belongs to a number.
    .replace(/(?<![A-Z0-9.$])(\$?)([A-Z]{1,3})(\$?)(\d+)/g, (_, fixedC, letters, fixedR, digits) => {
      const c = columnIndex(letters) + (fixedC ? 0 : dc),
        r = Number(digits) + (fixedR ? 0 : dr);
      if (c < 0 || r < 1 || c >= 200 || r > 2000) unsupported(address);
      return fixedC + columnName(c) + fixedR + r;
    });
  if (source.length > 499) limit();
  return "=" + source;
}

export function excelDirectory(buffer: ArrayBuffer) {
  if (buffer.byteLength > MAX_BYTES) limit();
  let budget = MAX_BYTES;
  const metadata = unzipSync(new Uint8Array(buffer), { filter(entry) {
    if (!["xl/workbook.xml", "xl/_rels/workbook.xml.rels"].includes(entry.name)) return false;
    budget -= entry.originalSize;
    if (budget < 0) limit();
    return true;
  }});
  function parse(name: string) {
    if (!metadata[name]) unsupported();
    const text = strFromU8(metadata[name]);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) unsupported();
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (all(doc, "parsererror").length) unsupported();
    return doc;
  }
  const rels = new Map(all(parse("xl/_rels/workbook.xml.rels"), "Relationship")
    .map(node => [attr(node, "Id"), attr(node, "Target")]));
  const sheets = all(parse("xl/workbook.xml"), "sheet")
    .filter(node => !["hidden", "veryHidden"].includes(attr(node, "state")))
    .map(node => {
      const id = attr(node, "r:id") || node.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || "";
      const target = rels.get(id) ?? "";
      return { name: attr(node, "name"), path: target.startsWith("/") ? target.slice(1) : "xl/" + target };
    });
  if (!sheets.length) unsupported();
  return sheets;
}

export function readExcelGrid(buffer: ArrayBuffer, selected?: number, includeBudgetValues = false, onSheet?: (name: string) => void): ExcelGrid[] {
  const directory = excelDirectory(buffer);
  if (selected !== undefined && !directory[selected]) unsupported();
  const wanted = new Set((selected === undefined ? directory : [directory[selected]]).map(s => s.path));
  if (buffer.byteLength > MAX_BYTES) limit();
  // Keep the budget importer's 64 MiB expanded worksheet limit.
  let remaining = includeBudgetValues ? 64 * 1024 * 1024 : MAX_BYTES;
  const files = unzipSync(new Uint8Array(buffer), {
    filter(entry) {
      if (
        !/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[\w-]+\.xml)$/.test(
          entry.name
        )
      )
        return false;
      if (entry.name.startsWith("xl/worksheets/") && !wanted.has(entry.name)) return false;
      remaining -= entry.originalSize;
      if (remaining < 0) limit();
      return true;
    }
  });
  function xml(path: string) {
    const bytes = files[path];
    if (!bytes) return unsupported();
    const text = strFromU8(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) unsupported();
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (all(doc, "parsererror").length) unsupported();
    return doc;
  }
  const book = xml("xl/workbook.xml");
  const date1904 = /^(1|true)$/.test(all(book, "workbookPr")[0]?.getAttribute("date1904") ?? "");
  const rels = new Map(
    all(xml("xl/_rels/workbook.xml.rels"), "Relationship").map((el) => [
      attr(el, "Id"),
      attr(el, "Target")
    ])
  );
  const strings = files["xl/sharedStrings.xml"]
    ? all(xml("xl/sharedStrings.xml"), "si").map((el) =>
        all(el, "t")
          .map((n) => n.textContent)
          .join("")
      )
    : [];
  const dateFormats = new Set([14, 15, 16, 17, 22]);
  const dates = new Set<number>();
  if (files["xl/styles.xml"]) {
    const styles = xml("xl/styles.xml");
    for (const fmt of all(styles, "numFmt")) {
      if (/[yd]/i.test(attr(fmt, "formatCode").replace(/"[^"]*"|\[[^\]]*\]/g, "")))
        dateFormats.add(Number(attr(fmt, "numFmtId")));
    }
    const formats = all(styles, "cellXfs")[0];
    if (formats)
      all(formats, "xf").forEach((el, i) => {
        if (dateFormats.has(Number(attr(el, "numFmtId")))) dates.add(i);
      });
  }
  const sheets = all(book, "sheet").filter(
    (el) => !["hidden", "veryHidden"].includes(attr(el, "state"))
  );
  if (selected !== undefined) sheets.splice(0, sheets.length, sheets[selected]);
  if (sheets.length > 32) limit();
  let space = 50000;
  const output: ExcelGrid[] = [];
  for (const sheet of sheets) {
    onSheet?.(attr(sheet, "name"));
    const path =
      rels.get(
        attr(sheet, "r:id") ||
          sheet.getAttributeNS(
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
            "id"
          ) ||
          ""
      ) ?? "";
    if (!/^(\/xl\/)?worksheets\/[\w-]+\.xml$/.test(path)) unsupported();
    const doc = xml(path.startsWith("/") ? path.slice(1) : "xl/" + path);
    const grid: string[][] = [];
    const anchors = new Map<string, { r: number; c: number; source: string }>();
    const cached = new Map<string, number>();
    const inputs = new Map<string, string>();
    let formulas = 0,
      cols = 0;
    for (const el of all(doc, "c")) {
      const f = all(el, "f")[0];
      const raw = all(el, "v")[0]?.textContent ?? "";
      const type = attr(el, "t");
      if (!f && !raw && type !== "inlineStr") continue;
      const addr = attr(el, "r");
      const { r, c } = position(addr);
      let text = raw;
      if (f) {
        const kind = attr(f, "t");
        if (kind && kind !== "normal" && kind !== "shared") unsupported(addr);
        const id = attr(f, "si");
        const expr = f.textContent ?? "";
        if (kind === "shared" && expr) anchors.set(id, { r, c, source: expr });
        const origin = kind === "shared" ? anchors.get(id) : { r, c, source: expr };
        if (!origin) return unsupported(addr);
        text = excelFormula(origin.source, r - origin.r, c - origin.c, addr);
        formulas++;
        if (raw && Number.isFinite(Number(raw))) {
          const expected = sheetNumber(raw.trim());
          if (expected === null) unsupported(addr, true);
          cached.set(r + "|" + c, expected);
        }
      } else if (type === "s" || type === "inlineStr" || type === "str") {
        text =
          type === "s"
            ? strings[Number(raw)]
            : type === "inlineStr"
              ? all(el, "t")
                  .map((n) => n.textContent)
                  .join("")
              : raw;
        if (text === undefined) unsupported(addr);
        if (text.trim().startsWith("=") || ambiguousNumber(text) || freeValue(text).value !== null)
          text = "'" + text;
      } else if (type === "b") text = raw === "1" ? "TRUE" : "FALSE";
      else if (type === "e") unsupported(addr);
      else if (dates.has(Number(attr(el, "s"))) && Number.isFinite(Number(raw))) {
        const day = Number(raw);
        if (!Number.isInteger(day)) unsupported(addr);
        const date = new Date((day - (date1904 ? 24107 : day < 60 ? 25568 : 25569)) * 86400000);
        text = date.toISOString().slice(0, 10).split("-").reverse().join(".");
      } else if (!type || type === "n") {
        // Preserve the numeric type across the string-only storage boundary.
        // A 16-digit number typed by hand might instead be a card number.
        const literal = raw.trim();
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(literal))
          unsupported(addr);
        const numeric = sheetNumber(literal);
        if (numeric === null) unsupported(addr, true);
        if (scientificLiteral(literal) || freeValue(literal).value !== numeric)
          text = "=" + literal;
        if (freeValue(text).value !== numeric) unsupported(addr);
      }
      if (!text.trim()) continue;
      if (text.length > 500) limit();
      cols = Math.max(cols, c + 1);
      if (Math.max(grid.length, r + 1) * cols > space) limit();
      while (grid.length <= r) grid.push([]);
      grid[r][c] = text;
      inputs.set(r + "|" + c, text);
    }
    if (!grid.length) continue;
    space -= grid.length * cols;
    const values = evaluateFreeGrid(inputs, freeValue);
    const circular: string[] = [];
    for (const [key, cell] of values) {
      if (cell.text !== "cycle") continue;
      const [r, c] = key.split("|").map(Number);
      circular.push(columnName(c) + (r + 1));
      if (circular.length === 20) break;
    }
    if (circular.length)
      throw new Error("cycle:" + attr(sheet, "name") + " · " + circular.join(", "));
    const mismatches: ExcelGrid["mismatches"] = [];
    for (const [key, input] of inputs) {
      if (!input.startsWith("=")) continue;
      const value = values.get(key);
      if (!value || value.error || value.value === null || !Number.isFinite(value.value)) {
        const [r, c] = key.split("|").map(Number);
        return unsupported(columnName(c) + (r + 1));
      }
      const expected = cached.get(key);
      if (
        expected !== undefined &&
        Math.abs(expected - value.value) >
          Math.min(0.005, Math.max(1, Math.abs(expected)) * Number.EPSILON * 8)
      ) {
        const [r, c] = key.split("|").map(Number);
        mismatches.push({ address: columnName(c) + (r + 1), expected, actual: value.value });
      }
    }
    output.push({
      name: attr(sheet, "name"),
      kind: "free",
      grid,
      // Only the explicit "transfer amounts" action may use this projection.
      // The workbook import keeps physical coordinates and live formulas.
      ...(includeBudgetValues ? {
        budgetValues: grid.map((row, r) => Array.from(row, (input, c) =>
          input?.startsWith("=") ? String(values.get(r + "|" + c)!.value)
            : (input ?? "").replace(/^'/, "").trim()))
      } : {}),
      formulas,
      differences: mismatches.length,
      compared: cached.size,
      mismatches
    });
  }
  if (!output.length) unsupported();
  return output;
}
