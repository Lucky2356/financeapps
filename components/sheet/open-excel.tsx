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

export function OpenExcel({ onImported }: { onImported: (id: string) => void }) {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sheets, setSheets] = useState<ExcelGrid[]>([]);
  async function preview(file: File) {
    setBusy(true);
    setSheets([]);
    setError("");
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error("limit");
      const { readExcelGrid } = await import("@/lib/sheet/excel-grid");
      setSheets(readExcelGrid(await file.arrayBuffer()));
    } catch (reason) {
      const msg = reason instanceof Error ? reason.message : "";
      const cell = /^unsupported:([A-Z]+\d+)$/.exec(msg)?.[1];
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
              if (file) void preview(file);
            }}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            <FileUp className="size-4" />
            {t(busy ? "loading.generic" : "wb.choose")}
          </Button>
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
                </li>
              ))}
            </ul>
          )}
          {sheets.some((s) => s.differences > 0) && (
            <p role="alert" className="text-sm text-warning">
              {t("wb.warning")}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{t("wb.note")}</p>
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
