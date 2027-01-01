"use client";
import { FileSpreadsheet, FileUp } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import { apiClient } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n/context";
import type { ExcelGrid } from "@/lib/sheet/excel-grid";
import { checkText } from "./check-text";
import { useAmountsHidden } from "@/components/amounts-toggle";

function Comparison({ sheet }: { sheet: ExcelGrid }) {
  const { locale } = useI18n();
  const words = checkText(locale);
  const hidden = useAmountsHidden();
  const [limit, setLimit] = useState(20);
  return (
    <div className="w-full space-y-1 text-xs">
      <p>
        {words.cached} {sheet.compared}/{sheet.formulas} · {words.missing}{" "}
        {sheet.formulas - sheet.compared}
      </p>
      {sheet.differences > 0 && (
        <details open>
          <summary className="cursor-pointer py-2 font-semibold">
            {words.differences} · {sheet.differences}
          </summary>
          <ol className="max-h-44 overflow-y-auto tabular-nums">
            {sheet.mismatches.slice(0, limit).map(({ address, expected, actual }) => (
              <li key={address} className="py-1">
                <strong>{address}</strong> {hidden ? "•••" : `${expected} → ${actual}`}
              </li>
            ))}
          </ol>
          {limit < sheet.differences && (
            <Button variant="ghost" size="sm" onClick={() => setLimit(limit + 50)}>
              {words.more}
            </Button>
          )}
        </details>
      )}
    </div>
  );
}

export function OpenExcel({ onImported }: { onImported: (id: string) => void }) {
  const { t, locale } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sheets, setSheets] = useState<ExcelGrid[]>([]);
  const [book, setBook] = useState<{ file: File; names: string[] } | null>(null);
  async function preview(file: File, selected?: number) {
    setBusy(true);
    setSheets([]);
    setError("");
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error("limit");
      const { excelDirectory, readExcelGrid } = await import("@/lib/sheet/excel-grid");
      const bytes = await file.arrayBuffer();
      if (selected === undefined) {
        const names = excelDirectory(bytes).map(sheet => sheet.name);
        if (names.length > 1) {
          setBook({ file, names });
          return;
        }
      }
      setSheets(readExcelGrid(bytes, selected === -1 ? undefined : selected));
    } catch (reason) {
      const msg = reason instanceof Error ? reason.message : "";
      if (msg.startsWith("cycle:")) {
        setError(checkText(locale).cycle + " · " + msg.slice(6));
        return;
      }
      const cell = /^unsupported:([A-Z]+\d+)$/.exec(msg)?.[1];
      if (cell && reason instanceof Error && reason.name === "ExcelPrecisionError") {
        setError(cell + " · " + checkText(locale).unsafeImport);
        return;
      }
      setError(
        cell ? t("wb.unsupported", { cell }) : t(msg === "limit" ? "wb.limit" : "wb.notSupported")
      );
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      const result = await apiClient.post("/sheets", {
        action: "importWorkbook",
        sheets: sheets.map(({ name, kind, grid }) => ({ name, kind, grid }))
      });
      setOpen(false);
      setBook(null);
      setSheets([]);
      onImported(result.created[0].id);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button onClick={() => setOpen(true)} data-testid="excel-open">
        <FileSpreadsheet className="size-4" />
        {t("wb.excel")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) {
            setOpen(v);
            setBook(null);
            setSheets([]);
            setError("");
          }
        }}
      >
        <DialogContent data-testid="excel-preview">
          <DialogHeader>
            <DialogTitle>{t("wb.excel")}</DialogTitle>
            <DialogDescription>{t("wb.excelHelp")}</DialogDescription>
          </DialogHeader>
          <input
            ref={fileRef}
            hidden
            type="file"
            accept=".xlsx"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) { setBook(null); void preview(file); }
            }}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            <FileUp className="size-4" />
            {t(busy ? "loading.generic" : "wb.choose")}
          </Button>
          {book && <label className="grid min-w-0 gap-2 text-sm">
            {locale === "en" ? "Select worksheets" : "Выберите листы"}
            <select className="h-11 w-full min-w-0 rounded-md border bg-background px-2 text-foreground"
              disabled={busy} defaultValue="" onChange={event => void preview(book.file, Number(event.target.value))}>
              <option value="" disabled>{locale === "en" ? "Choose a sheet" : "Выберите лист"}</option>
              {book.names.map((name, i) => <option key={i} value={i}>{name}</option>)}
              <option value="-1">{locale === "en" ? "All visible sheets" : "Все видимые листы"}</option>
            </select>
          </label>}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {sheets.length > 0 && (
            <ul className="divide-y">
              {sheets.map((sheet) => (
                <li
                  key={sheet.name}
                  className="flex flex-wrap justify-between gap-2 py-2 text-sm [overflow-wrap:anywhere]"
                >
                  <strong>{sheet.name}</strong>
                  <span className="text-muted-foreground">
                    {t("wb.preview", { rows: sheet.grid.length, count: sheet.formulas })}
                  </span>
                  {sheet.formulas > 0 && <Comparison sheet={sheet} />}
                </li>
              ))}
            </ul>
          )}
          {sheets.some((s) => s.differences > 0) && (
            <p role="alert" className="text-sm text-warning">
              {t("wb.warning")}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t("wb.note")} {checkText(locale).ignoreHidden}
          </p>
          {sheets.length > 0 && (
            <DialogFooter>
              <Button disabled={busy} onClick={() => void save()}>
                {t("wb.importCopy")}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
