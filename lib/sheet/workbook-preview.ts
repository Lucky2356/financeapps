import { unzipSync, strFromU8, zipSync } from "fflate";

// Inspect the directory and workbook metadata before inflating worksheet XML.
export function previewWorkbook(bytes: Uint8Array, tooLarge: string) {
  let total = 0;
  const metadata = unzipSync(bytes, { filter(entry) {
    total += entry.originalSize;
    if (!["xl/workbook.xml", "xl/_rels/workbook.xml.rels"].includes(entry.name)) return false;
    if (entry.originalSize > 2 ** 20) throw new Error(tooLarge);
    return true;
  }});
  const xml = (path: string) => new DOMParser().parseFromString(strFromU8(metadata[path]), "application/xml");
  const targets = new Map(Array.from(xml("xl/_rels/workbook.xml.rels").getElementsByTagNameNS("*", "Relationship"),
    node => [node.getAttribute("Id"), node.getAttribute("Target")]));
  const sheets = Array.from(xml("xl/workbook.xml").getElementsByTagNameNS("*", "sheet"), node => {
    const target = targets.get(node.getAttribute("r:id"));
    return { name: node.getAttribute("name") ?? "",
      path: target ? new URL(target, "https://local.invalid/xl/workbook.xml").pathname.slice(1) : "" };
  });
  const limit = 64 * 1024 * 1024;
  if (!sheets.length || sheets.some(sheet => !sheet.path)) {
    if (total > limit) throw new Error(tooLarge);
    return null;
  }
  if (total < 8 * 1024 * 1024 && bytes.length < 1024 * 1024) return null;
  return {
    names: sheets.map(sheet => sheet.name),
    select(index: number) {
      if (index < 0) {
        if (total > limit) throw new Error(tooLarge);
        return new Uint8Array(bytes).buffer;
      }
      const omit = new Set(sheets.filter((_, i) => i !== index).map(s => s.path));
      let expanded = 0;
      const entries = unzipSync(bytes, { filter(entry) {
        if (omit.has(entry.name) || !entry.name.startsWith("xl/") ||
            !(entry.name.endsWith(".xml") || entry.name.endsWith(".rels"))) return false;
        expanded += entry.originalSize;
        if (expanded > limit) throw new Error(tooLarge);
        return true;
      }});
      return new Uint8Array(zipSync(entries, { level: 0 })).buffer;
    }
  };
}
