"use client";

// Перенос таблицы из Excel.
//
// Два пути, оба без набора руками: вставить скопированное (выделил в Excel,
// Ctrl+C, сюда Ctrl+V) или выбрать файл .xlsx/.csv. Дальше — экран «что где»:
// приложение уже угадало, какой столбец Остаток, какой доходы, какой уходит в
// сбережения и с какой категорией учёта связан каждый расход; поправить можно
// любой. И сверка: Итог, который посчитает таблица, против Итога из Excel.

import { CheckCircle2, FileUp, TriangleAlert } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { monthLabel, useSheetText } from "@/components/sheet/sheet-text";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import { decodeTextBytes } from "@/lib/files/decode-text";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { intlLocale } from "@/lib/i18n/display-locale";
import type { ImportPageData } from "@/lib/data";
import {
  buildPayload,
  checkTotals,
  gridFromText,
  planImport,
  type Grid,
  type ImportColumn,
  type ImportPlan,
  type ImportRole
} from "@/lib/sheet/import";
import { SHEET_COLUMN_KINDS } from "@/lib/sheet/model";

const CREATE = "__create__";
const NONE = "__none__";

export function SheetImportDialog({
  sheetId = "main",
  open,
  onOpenChange,
  categories,
  hasSheet,
  onImported
}: {
  sheetId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: ImportPageData["categories"];
  hasSheet: boolean;
  onImported: () => Promise<void>;
}) {
  const { words, format, locale, count } = useSheetText();
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [sheets, setSheets] = useState<ReturnType<typeof import("@/lib/sheet/workbook-preview").readBudgetWorkbook>>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const refs = useMemo(
    () =>
      categories.map((category) => ({
        id: category.id,
        label: category.label,
        kind: category.kind as "INCOME" | "EXPENSE"
      })),
    [categories]
  );

  function fromGrid(grid: Grid) {
    setPlan(planImport(grid, refs));
  }

  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [preview, setPreview] = useState<ReturnType<typeof import("@/lib/sheet/workbook-preview").previewWorkbook>>(null);
  const [sheetError, setSheetError] = useState("");
  const sourceRevision = useRef(0);

  function showWorkbook(list: typeof sheets) {
    setSkipped(new Set());
    setSheets(list);
    setSheetIndex(0);
    fromGrid(list[0].amounts);
    setPreview(null);
  }

  function workbookError(cause: unknown) {
    const message = cause instanceof Error ? cause.message : "";
    const cell = /^unsupported:([A-Z]+\d+)$/.exec(message)?.[1];
    const sheetName = (cause as { sheetName?: string } | null)?.sheetName;
    if (cell) return t("wb.unsupported", { cell: sheetName ? sheetName + " · " + cell : cell });
    if (message.startsWith("cycle:")) return (locale === "en" ? "Circular references in " : "Циклические ссылки на листе ") + message.slice(6);
    return t(message === "limit" ? "wb.limit" : "wb.notSupported");
  }

  function closeImport() {
    if (busy) return;
    sourceRevision.current++;
    setPreview(null);
    setSheets([]);
    setText("");
    setPlan(null);
    setSkipped(new Set());
    onOpenChange(false);
  }

  async function onFile(file: File) {
    const revision = ++sourceRevision.current;
    setSheetError("");
    setPreview(null);
    setSheets([]);
    setText("");
    setPlan(null);
    setSkipped(new Set());
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error(locale === "en" ? "Select a file up to 16 MiB" : "Выберите файл до 16 МиБ");
      if (/\.xlsx$/i.test(file.name)) {
        const { previewWorkbook, readBudgetWorkbook } = await import("@/lib/sheet/workbook-preview");
        const bytes = await file.arrayBuffer();
        if (revision !== sourceRevision.current) return;
        const info = previewWorkbook(bytes);
        if (info) { setPreview(info); return; }
        showWorkbook(readBudgetWorkbook(bytes));
      } else {
        // Не текстом файла: он читается только как UTF-8, и CSV из Excel в cp1251
        // превращался в «����» — ни шапки, ни месяцев. Как у импорта выписок.
        const content = decodeTextBytes(await file.arrayBuffer());
        if (revision !== sourceRevision.current) return;
        setSheets([]);
        setText(content);
        fromGrid(gridFromText(content));
      }
    } catch (cause) {
      if (revision !== sourceRevision.current) return;
      toast.error(/\.xlsx$/i.test(file.name) ? workbookError(cause) : format(words.importBadFile, { error: (cause as Error).message }));
    }
  }

  function loadSelected(index: number) {
    if (!preview) return;
    sourceRevision.current++;
    try {
      showWorkbook(preview.select(index));
    } catch (error) {
      setSheetError(workbookError(error));
    }
  }

  const payload = plan && plan.rows.length > 0 ? buildPayload(plan) : null;

  // Формулы привязаны к координатам и требуют свободного листа даже при наличии месяцев.
  const wholeBook = useMemo(
    () =>
      sheets.map((sheet) => {
        const found = planImport(sheet.amounts, refs);
        return !sheet.formulas && found.rows.length > 0
          ? {
              name: sheet.name,
              kind: "budget" as const,
              months: found.rows.length,
              plan: found,
              grid: sheet.grid,
              rows: 0,
              cols: 0
            }
          : {
              name: sheet.name,
              kind: "free" as const,
              months: 0,
              plan: null,
              grid: sheet.grid,
              rows: sheet.grid.length,
              cols: sheet.grid.reduce((most, line) => Math.max(most, line.length), 0)
            };
      }),
    [sheets, refs]
  );

  const onlyFree = sheets.length === 1 && wholeBook[0]?.kind === "free" && !plan?.rows.length;

  async function runWholeBook() {
    setBusy(true);
    try {
      const chosen = wholeBook
        .filter((_, index) => !skipped.has(index))
        .map((item) =>
          item.kind === "budget" && item.plan
            ? { name: item.name, kind: "budget", payload: buildPayload(item.plan) }
            : { name: item.name, kind: "free", grid: item.grid }
        );
      await apiClient.post("/sheets", { action: "importWorkbook", sheets: chosen });
      window.dispatchEvent(new Event("workbook-changed"));
      await onImported();
      toast.success(t("wb.importedAll", { count: chosen.length }));
      onOpenChange(false);
      setPlan(null);
      setSheets([]);
      setSkipped(new Set());
    } catch (cause) {
      toast.error((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const totals = plan && payload ? checkTotals(plan, payload) : null;

  function setColumn(index: number, patch: Partial<ImportColumn>) {
    setPlan((was) =>
      was
        ? {
            ...was,
            columns: was.columns.map((column) =>
              column.index === index ? { ...column, ...patch } : column
            )
          }
        : was
    );
  }

  async function run() {
    if (!payload || !plan) return;
    setBusy(true);
    try {
      await apiClient.post("/sheet", { sheetId, action: "import", payload });
      await onImported();
      toast.success(format(words.imported, { months: count(plan.rows.length, "months") }));
      onOpenChange(false);
      setPlan(null);
      setText("");
      setSheets([]);
    } catch (cause) {
      toast.error((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const roles: ImportRole[] = [...SHEET_COLUMN_KINDS, "total", "skip"];

  return (
    <Dialog open={open} onOpenChange={next => next ? onOpenChange(true) : closeImport()}>
      <DialogContent className="sm:max-w-3xl" data-testid="sheet-import">
        <DialogHeader>
          <DialogTitle>{words.importTitle}</DialogTitle>
          <DialogDescription>{words.importLead}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          <Label htmlFor="sheet-paste">{words.importPaste}</Label>
          <Textarea
            id="sheet-paste"
            rows={4}
            className="font-mono text-xs"
            value={text}
            placeholder={t("ui.sheetImport.pastePlaceholder")}
            onChange={(event) => {
              sourceRevision.current++;
              setPreview(null);
              setText(event.target.value);
              setSheets([]);
              fromGrid(gridFromText(event.target.value));
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => fileRef.current?.click()}
            >
              <FileUp className="size-4" />
              {words.importFile}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void onFile(file);
                event.target.value = "";
              }}
            />
            {preview && <Select value="" onValueChange={value => void loadSelected(Number(value))}>
              <SelectTrigger data-testid="budget-sheet-picker" aria-label={words.importSheetPick} className="max-w-full">
                <SelectValue placeholder={words.importSheetPick} />
              </SelectTrigger>
              <SelectContent>
                {preview.names.map((name, i) => <SelectItem key={i} value={String(i)}>{name}</SelectItem>)}
                <SelectItem value="-1">{locale === "en" ? "All sheets" : "Все листы"}</SelectItem>
              </SelectContent>
            </Select>}
            {sheets.length > 1 ? (
              <Select
                value={String(sheetIndex)}
                onValueChange={(value) => {
                  const index = Number(value);
                  setSheetIndex(index);
                  fromGrid(sheets[index].amounts);
                }}
              >
                <SelectTrigger className="w-48" aria-label={words.importSheetPick}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sheets.map((sheet, index) => (
                    <SelectItem key={sheet.name} value={String(index)}>
                      {words.importSheetPick}: {sheet.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>
          {preview && sheetError && (
            <p role="alert" className="break-words text-sm text-destructive">
              {sheetError} {locale === "en" ? "You can choose another sheet." : "Можно выбрать другой лист."}
            </p>
          )}
        </div>

        {sheets.length > 1 || wholeBook[0]?.kind === "free" ? (
          <div className="space-y-2 rounded-lg border p-3" data-testid="workbook-import">
            <p className="text-sm font-medium">
              {t("wb.importAllTitle", { count: sheets.length })}
            </p>
            <p className="text-xs text-muted-foreground">{t("wb.importAllLead")}</p>
            {sheets.some((sheet, i) => sheet.differences && !skipped.has(i)) && (
              <p className="text-sm text-warning" role="status">
                {locale === "en"
                  ? "Some formulas differ from the saved Excel results. The app will use recalculated values."
                  : "Результаты некоторых формул отличаются от сохранённых в Excel. Приложение использует пересчитанные значения."}
              </p>
            )}
            <ul className="space-y-1 text-sm">
              {wholeBook.map((item, index) => (
                <li key={`${item.name}-${index}`} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-foreground"
                    checked={!skipped.has(index)}
                    aria-label={item.name}
                    onChange={(event) =>
                      setSkipped((was) => {
                        const next = new Set(was);
                        if (event.target.checked) next.delete(index);
                        else next.add(index);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {item.kind === "budget"
                      ? t("wb.importAsBudget", { months: item.months })
                      : t("wb.importAsFree", { rows: item.rows, cols: item.cols })}
                  </span>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              size="sm"
              disabled={busy || wholeBook.length === skipped.size}
              onClick={() => void runWholeBook()}
              data-testid="workbook-import-run"
            >
              {t("wb.importAll", { count: wholeBook.length - skipped.size })}
            </Button>
          </div>
        ) : null}

        {onlyFree ? null : !plan ? (
          <p className="text-sm text-muted-foreground">{words.importNothing}</p>
        ) : (
          <div className="space-y-3">
            {sheets[sheetIndex]?.formulas > 0 && plan.rows.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {locale === "en"
                  ? "To copy amounts only, use the budget settings below. To keep formulas, import the workbook above."
                  : "В бюджет ниже переносятся только суммы. Чтобы сохранить формулы, перенесите файл кнопкой выше."}
              </p>
            )}
            {plan.warnings.map((warning) => (
              <p key={warning} className="text-sm text-warning">
                {warning}
              </p>
            ))}
            {plan.rows.length > 0 ? (
              <p className="text-sm" data-testid="sheet-import-found">
                {format(words.importFound, {
                  months: count(plan.rows.length, "months"),
                  from: monthLabel(plan.rows[0].month, locale),
                  to: monthLabel(plan.rows[plan.rows.length - 1].month, locale),
                  columns: count(
                    plan.columns.filter((column) => column.role !== "month").length,
                    "columns"
                  )
                })}
              </p>
            ) : null}
            {plan.markers.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                {format(words.importMarkers, {
                  items: plan.markers
                    .map(
                      (marker) =>
                        `${marker.label} ${formatDate(marker.date)} — ${marker.amount.toLocaleString(intlLocale(locale === "en" ? "en" : "ru"))}`
                    )
                    .join("; ")
                })}
              </p>
            ) : null}
            {totals && totals.checked > 0 ? (
              totals.mismatched.length === 0 ? (
                <p
                  className="flex items-start gap-2 text-sm text-success"
                  data-testid="sheet-import-ok"
                >
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                  {format(words.importTotalsOk, { months: count(totals.checked, "monthsIn") })}
                </p>
              ) : (
                <p className="flex items-start gap-2 text-sm text-warning">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  {format(words.importTotalsBad, {
                    months: count(totals.mismatched.length, "monthsIn"),
                    month: monthLabel(totals.mismatched[0].month, locale),
                    file: totals.mismatched[0].file.toLocaleString(
                      intlLocale(locale === "en" ? "en" : "ru")
                    ),
                    ours: totals.mismatched[0].ours.toLocaleString(
                      intlLocale(locale === "en" ? "en" : "ru")
                    )
                  })}
                </p>
              )
            ) : null}

            <div className="max-h-[40svh] overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted text-xs">
                  <tr>
                    <th className="px-2 py-1.5 text-left">{words.importColumns}</th>
                    <th className="px-2 py-1.5 text-left">{words.importRole}</th>
                    <th className="px-2 py-1.5 text-left">{words.columnCategory}</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.columns
                    .filter((column) => column.role !== "month")
                    .map((column) => {
                      const categoryKind =
                        column.role === "income"
                          ? "INCOME"
                          : column.role === "expense"
                            ? "EXPENSE"
                            : null;
                      const value = column.categoryId ?? (column.createCategory ? CREATE : NONE);
                      return (
                        <tr key={column.index} className="border-t">
                          <td className="px-2 py-1.5">
                            <span className="font-medium">{column.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {plan.rows
                                .slice(0, 3)
                                .map((row) => row.cells[column.index] || "—")
                                .join(" · ")}
                            </span>
                          </td>
                          <td className="px-2 py-1.5">
                            <Select
                              value={column.role}
                              onValueChange={(next) => {
                                if (!next) return;
                                const role = next as ImportRole;
                                const kind =
                                  role === "income"
                                    ? "INCOME"
                                    : role === "expense"
                                      ? "EXPENSE"
                                      : null;
                                setColumn(column.index, {
                                  role,
                                  categoryId: null,
                                  createCategory: kind
                                });
                              }}
                            >
                              <SelectTrigger
                                className="h-8 w-44"
                                aria-label={`${words.importRole}: ${column.name}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {roles.map((role) => (
                                  <SelectItem key={role} value={role}>
                                    {role === "total"
                                      ? words.importTotalCol
                                      : role === "skip"
                                        ? words.importSkip
                                        : words.kinds[role as keyof typeof words.kinds]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="px-2 py-1.5">
                            {categoryKind ? (
                              <Select
                                value={value}
                                onValueChange={(next) => {
                                  if (!next) return;
                                  setColumn(column.index, {
                                    categoryId: next === CREATE || next === NONE ? null : next,
                                    createCategory: next === CREATE ? categoryKind : null
                                  });
                                }}
                              >
                                <SelectTrigger
                                  className="h-8 w-48"
                                  aria-label={`${words.columnCategory}: ${column.name}`}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={CREATE}>
                                    {format(words.importCreate, { name: column.name })}
                                  </SelectItem>
                                  <SelectItem value={NONE}>{words.noCategory}</SelectItem>
                                  {categories
                                    .filter((category) => category.kind === categoryKind)
                                    .map((category) => (
                                      <SelectItem key={category.id} value={category.id}>
                                        {category.label}
                                      </SelectItem>
                                    ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
            {hasSheet ? (
              <p className="text-xs text-muted-foreground">{words.importReplace}</p>
            ) : null}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={closeImport}>
            {words.cancel}
          </Button>
          {!onlyFree && <Button type="button" disabled={!payload || busy} onClick={() => void run()}>
            {words.importGo}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
