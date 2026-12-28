"use client";

import { FileUp, CalendarDays } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

import { SheetImportDialog } from "@/components/sheet/sheet-import-dialog";
import { type SheetCount, type SheetFormat, type SheetWords } from "@/components/sheet/sheet-types";
import { SheetWizard } from "@/components/sheet/sheet-wizard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ImportPageData } from "@/lib/data";
import { useI18n } from "@/lib/i18n/context";

/** Таблицы ещё нет: три шага и три способа начать. */
export function SheetEmpty({
  sheetId,
  words,
  format,
  count,
  categories,
  current,
  wizardOpen,
  setWizardOpen,
  importOpen,
  setImportOpen,
  reload,
  reloadRefs
}: {
  sheetId: string;
  words: SheetWords;
  format: SheetFormat;
  count: SheetCount;
  categories: ImportPageData["categories"];
  current: string;
  wizardOpen: boolean;
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  importOpen: boolean;
  setImportOpen: Dispatch<SetStateAction<boolean>>;
  act: (body: Record<string, unknown>, done?: string) => Promise<unknown>;
  reload: () => Promise<void>;
  reloadRefs: () => Promise<void>;
}) {
  const { t } = useI18n();
  return (
    <>
      <Card data-testid="sheet-empty">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="max-w-lg space-y-1">
            <h2 className="text-lg font-semibold">{words.emptyTitle}</h2>
            <p className="text-sm text-muted-foreground">{t("wb.budgetNote")}</p>
          </div>
          <div className="flex flex-wrap gap-2 max-sm:grid max-sm:w-full">
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-11 whitespace-normal py-2"
              onClick={() => setWizardOpen(true)}
            >
              <CalendarDays className="size-4" />
              {words.emptyCreate}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-auto min-h-11 whitespace-normal py-2"
              onClick={() => setImportOpen(true)}
            >
              <FileUp className="size-4" />
              {words.emptyImport}
            </Button>
          </div>
        </CardContent>
      </Card>
      <SheetWizard
        sheetId={sheetId}
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        categories={categories}
        current={current}
        words={words}
        format={format}
        count={count}
        onCreated={async () => {
          await Promise.all([reload(), reloadRefs()]);
        }}
      />
      <SheetImportDialog
        sheetId={sheetId}
        open={importOpen}
        onOpenChange={setImportOpen}
        categories={categories}
        hasSheet={false}
        onImported={async () => {
          await Promise.all([reload(), reloadRefs()]);
        }}
      />
    </>
  );
}
