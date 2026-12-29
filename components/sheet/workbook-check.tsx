"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { apiClient } from "@/lib/api/client";
import { onDataChanged } from "@/lib/api/data-events";
import type { SheetTab } from "@/lib/api/local/sheets";
import { useI18n } from "@/lib/i18n/context";
import { columnName } from "@/lib/sheet/free-grid";
import { computeSheet } from "@/lib/sheet/model";
import { checkText } from "./check-text";

type Summary = { tab: SheetTab; errors: number; locations: string[] };

export function WorkbookCheck({
  sheets,
  open
}: {
  sheets: SheetTab[];
  open: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const words = checkText(locale);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Summary[] | null>(null);
  const revision = useRef(0);
  // Never display mixed versions if sync or a local save changes the book.
  useEffect(
    () =>
      onDataChanged(() => {
        revision.current++;
        setResult(null);
      }),
    []
  );

  async function check() {
    const snapshot = revision.current;
    setBusy(true);
    try {
      const report: Summary[] = [];
      // Check sheets in sequence. Never retain all cell grids, labels or amounts in the report.
      for (const tab of sheets) {
        const page = await apiClient.get(`/workbook?sheet=${encodeURIComponent(tab.id)}`);
        if (revision.current !== snapshot) throw new Error(t("api.edit.stale"));
        if (page.sheet.id !== tab.id) throw new Error(t("api.sheets.notFound"));
        let errors = 0;
        const locations: string[] = [];
        for (const cell of page.free?.cells ?? []) {
          if (!cell.error) continue;
          errors++;
          if (locations.length < 50)
            locations.push(
              (cell.cycle ? words.cycle + " " : "") + columnName(cell.c) + (cell.r + 1)
            );
        }
        if (page.budget) {
          const columns = new Map(page.budget.columns.map((column) => [column.id, column.name]));
          for (const row of computeSheet(page.budget).rows) {
            for (const [id, cell] of Object.entries(row.cells)) {
              if (!cell.error) continue;
              errors++;
              if (locations.length < 50)
                locations.push(row.month + " · " + (columns.get(id) ?? id));
            }
          }
        }
        report.push({ tab, errors, locations });
      }
      setResult(report);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        type="button"
        disabled={busy}
        onClick={() => void check()}
        data-testid="workbook-check"
      >
        {busy ? words.checking : words.check}
      </Button>
      <Dialog
        open={result !== null}
        onOpenChange={(value) => {
          if (!value) setResult(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {words.checked} · {result?.length}
          </DialogTitle>
          <ul className="divide-y text-sm">
            {result?.map(({ tab, errors, locations }) => (
              <li key={tab.id} className="space-y-1 py-2 [overflow-wrap:anywhere]">
                <button
                  type="button"
                  className="min-h-11 text-left font-semibold text-primary underline"
                  title={words.open}
                  onClick={() => {
                    setResult(null);
                    open(tab.id);
                  }}
                >
                  {tab.name || t("wb.main")}
                </button>
                <p className={errors ? "text-destructive" : "text-muted-foreground"}>
                  {words.issues} · {errors}
                </p>
                {errors > 0 && (
                  <p>
                    {locations.join(", ")}
                    {errors > locations.length && "…"}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
