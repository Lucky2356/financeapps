import { excelDirectory, readExcelGrid } from "@/lib/sheet/excel-grid";

// Keep visible indexes identical in the selector and the worksheet reader.
// The reader inflates only the requested worksheets, never hidden siblings.
export function previewWorkbook(buffer: ArrayBuffer) {
  const names = excelDirectory(buffer).map(sheet => sheet.name);
  if (names.length === 1) return null;
  return {
    names,
    select: (index: number) => readBudgetWorkbook(buffer, index)
  };
}

export function readBudgetWorkbook(buffer: ArrayBuffer, index = -1) {
  let sheetName = "";
  try {
    return readExcelGrid(buffer, index === -1 ? undefined : index, true, name => {
      sheetName = name;
    }).map(sheet => ({
      name: sheet.name,
      grid: sheet.grid,
      amounts: sheet.budgetValues!,
      formulas: sheet.formulas,
      differences: sheet.differences
    }));
  } catch (error) {
    if (sheetName && error instanceof Error) Object.assign(error, { sheetName });
    throw error;
  }
}
