import { unzipSync } from "fflate";
import { excelDirectory, readExcelGrid } from "@/lib/sheet/excel-grid";

// Keep visible indexes identical in the selector and the worksheet reader.
// The reader inflates only the requested worksheets, never hidden siblings.
export function previewWorkbook(buffer: ArrayBuffer) {
  let total = 0;
  unzipSync(new Uint8Array(buffer), { filter(entry) {
    total += entry.originalSize;
    return false;
  }});
  if (total < 8 * 1024 * 1024 && buffer.byteLength < 1024 * 1024) return null;
  return {
    names: excelDirectory(buffer).map(sheet => sheet.name),
    select: (index: number) => readBudgetWorkbook(buffer, index)
  };
}

export function readBudgetWorkbook(buffer: ArrayBuffer, index = -1) {
  return readExcelGrid(buffer, index === -1 ? undefined : index, true).map(sheet => ({
    name: sheet.name,
    grid: sheet.grid,
    amounts: sheet.budgetValues!,
    formulas: sheet.formulas,
    differences: sheet.differences
  }));
}
