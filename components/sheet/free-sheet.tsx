"use client";

// Свободный лист: клетки как в Excel.
//
// Сюда попадает всё, что из Excel переносится не бюджетом: списки, расчёты,
// таблички кредитов. Управление — как в Excel и как в бюджетном листе: выбор
// нажатием, ввод — двойным нажатием, Enter или просто набором; Enter — вниз,
// Tab — вправо, стрелки, Delete, Ctrl+V блоком прямо из Excel.
//
// И то, без чего «как в Excel» не выходило: ссылки в формулах (`=A1*B1`,
// `=СУММ(B2:B20)`, lib/sheet/free-grid.ts), выделение диапазона (Shift со
// стрелками, Shift+нажатие, протяжка мышью) с суммой выделенного внизу,
// Ctrl+C / Ctrl+X / Ctrl+Z, строка формулы над листом — в ней видно и
// правится то, что в клетке на самом деле, — и вставка строки или столбца.

import { Columns3, Plus, Redo2, Rows3, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ExcelMonth, monthLayout } from "@/components/sheet/excel-month";
import { useAmountsHidden } from "@/components/amounts-toggle";
import { useMediaQuery } from "@/hooks/use-media-query";
import { Segmented } from "@/components/ui/segmented";
import { QUIET_BUTTON } from "@/components/sheet/sheet-types";
import { Button } from "@/components/ui/button";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { apiClient } from "@/lib/api/client";
import { ambiguousNumber, columnLetter, freeValue, type WorkbookPage } from "@/lib/api/local/sheets";
import { useI18n } from "@/lib/i18n/context";
import { evaluateFreeGrid, referenceBoxes, type FreeShown } from "@/lib/sheet/free-grid";
import { checkText } from "./check-text";
import {
  boxOf,
  inBox,
  positionsIn,
  selectionAsText,
  selectionStats,
  type Position,
  type Selection
} from "@/lib/sheet/free-selection";
import { gridFromClipboard } from "@/lib/sheet/import";
import { cn } from "@/lib/utils";

type Cell = { r: number; c: number; input: string };

const EMPTY: WorkbookPage = {
  sheets: [],
  sheet: { id: "", name: "", kind: "free" },
  budget: null,
  free: { rows: 30, cols: 8, cells: [] }
};

/** Сколько правок помнит Ctrl+Z. */
const UNDO_DEPTH = 50;

const keyOf = ({ r, c }: Position) => `${r}|${c}`;

function firstAmbiguous(inputs: ReadonlyMap<string, string>) {
  for (const [key, input] of inputs) {
    if (!ambiguousNumber(input)) continue;
    const [r, c] = key.split("|").map(Number);
    return { r, c, input: input.trim(), numeric: freeValue("=" + input.trim()).value };
  }
  return null;
}

function CalculationReview({
  inputs,
  values,
  version
}: {
  inputs: ReadonlyMap<string, string>;
  values: ReadonlyMap<string, FreeShown>;
  version: "2.19.13" | "2.19.14";
}) {
  const { locale } = useI18n();
  const words = checkText(locale);
  const [limit, setLimit] = useState(20);
  // Compare identical inputs, never persisted results from a different edit.
  const changes = useMemo(() => {
    const old = evaluateFreeGrid(inputs, (input) => freeValue(input, version), version);
    const changed = [];
    for (const key of inputs.keys()) {
      const before = old.get(key);
      const now = values.get(key);
      if (!before || !now) continue;
      if (before.error === now.error && before.value === now.value) continue;
      if (before.value !== null && now.value !== null && Math.abs(before.value - now.value) < 1e-10)
        continue;
      const [r, c] = key.split("|").map(Number);
      changed.push({ address: columnLetter(c) + (r + 1), before, now });
    }
    return changed;
  }, [inputs, values, version]);
  if (!changes.length) return null;
  const label = (cell: FreeShown) =>
    cell.error ? words.errorCell : cell.value === null ? words.textCell : String(cell.value);
  return (
    <details className="rounded-xl border bg-card px-3 text-sm">
      <summary className="cursor-pointer py-3 font-semibold">{words.changed(version)} · {changes.length}</summary>
      <p>{version === "2.19.14" ? words.decimalReview : words.review}</p>
      <ol className="my-2 max-h-44 overflow-y-auto break-all tabular-nums">
        {changes.slice(0, limit).map(({ address, before, now }) => (
          <li key={address}>{address} · {label(before)} → {label(now)}</li>
        ))}
      </ol>
      {changes.length > limit && (
        <Button type="button" className="mb-2 min-h-11" onClick={() => setLimit(limit + 20)}>
          {words.more}
        </Button>
      )}
    </details>
  );
}

export function FreeSheet({ sheetId, onChanged }: { sheetId: string; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const phone = useMediaQuery("(max-width: 767px)");
  const hidden = useAmountsHidden();
  const [mode, setMode] = useState<"month" | "grid" | null>(null);
  const { data, reload } = useApiPageData(EMPTY, `/workbook?sheet=${encodeURIComponent(sheetId)}`);
  const free = data.free ?? EMPTY.free!;

  // Правки видны сразу, в книгу уходят следом.
  const [inputs, setInputs] = useState<Map<string, string>>(new Map());
  const [size, setSize] = useState({ rows: free.rows, cols: free.cols });
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setInputs(new Map(free.cells.map((cell) => [`${cell.r}|${cell.c}`, cell.input])));
    setSize({ rows: free.rows, cols: free.cols });
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [free]);

  const [selection, setSelection] = useState<Selection | null>(null);
  const selected = selection?.focus ?? null;
  const box = selection ? boxOf(selection) : null;
  const [editing, setEditing] = useState<{ position: Position; draft: string } | null>(null);
  // Строка формулы: свой черновик, пока в ней печатают.
  const [barDraft, setBarDraft] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // Протяжка мышью: нажата ли кнопка над листом.
  const dragging = useRef(false);
  // Ввод закрыт с клавиатуры (Enter, Tab, Esc) — следующая потеря фокуса полем
  // ввода уже ничего не значит. Без этого «сохранить на месте» при потере фокуса
  // возвращало выбор на ту же клетку, и Enter не опускал вниз.
  const closedByKey = useRef(false);
  // Строку формулы закрыли клавишей (Enter, Esc) — её потеря фокуса уже не пишет.
  const barHandled = useRef(false);
  // Что было в клетках до каждой правки — для Ctrl+Z.
  const [history, setHistory] = useState<Cell[][]>([]);
  const [future, setFuture] = useState<Cell[][]>([]);
  const [precise, setPrecise] = useState(false);
  const [freeze, setFreeze] = useState(true);
  const words = checkText(locale);

  useEffect(() => {
    const up = () => {
      dragging.current = false;
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  const number = useCallback(
    (value: number) =>
      value.toLocaleString(
        locale === "en" ? "en-GB" : "ru-RU",
        precise ? { maximumFractionDigits: 20 } : { maximumFractionDigits: 2 }
      ),
    [locale, precise]
  );

  const save = useCallback(
    async (cells: Cell[], options: { undoable?: boolean } = {}) => {
      if (cells.some((cell) => cell.r >= 2000 || cell.c >= 200 || cell.input.length > 500)) {
        toast.error(t("wb.tooLong"));
        return;
      }
      if (options.undoable !== false) {
        setFuture([]);
        const before = cells.map((cell) => ({ ...cell, input: inputs.get(keyOf(cell)) ?? "" }));
        setHistory((was) => [...was.slice(-(UNDO_DEPTH - 1)), before]);
      }
      setInputs((was) => {
        const next = new Map(was);
        for (const cell of cells) {
          if (cell.input.trim()) next.set(keyOf(cell), cell.input);
          else next.delete(keyOf(cell));
        }
        return next;
      });
      // Циклом: вставка из Excel бывает в сотни тысяч клеток, и разворот их в
      // аргументы Math.max падал бы с RangeError.
      setSize((was) => {
        let rows = was.rows;
        let cols = was.cols;
        for (const cell of cells) {
          if (cell.r + 1 > rows) rows = cell.r + 1;
          if (cell.c + 1 > cols) cols = cell.c + 1;
        }
        return { rows, cols };
      });
      try {
        await apiClient.post("/sheet", { sheetId, action: "setFree", cells });
      } catch (cause) {
        setHistory([]);
        setFuture([]);
        toast.error((cause as Error).message);
        await reload();
      }
    },
    [sheetId, reload, inputs, t]
  );

  function replay(redo: boolean) {
    const last = (redo ? future : history).at(-1);
    if (!last) return;
    const inverse = last.map((cell) => ({ ...cell, input: inputs.get(keyOf(cell)) ?? "" }));
    const pop = redo ? setFuture : setHistory;
    const push = redo ? setHistory : setFuture;
    pop((was) => was.slice(0, -1));
    push((was) => [...was, inverse]);
    void save(last, { undoable: false });
  }

  async function act(body: Record<string, unknown>) {
    try {
      await apiClient.post("/sheet", { sheetId, ...body });
      // Строки и столбцы сдвинулись — прежние «до правки» указывают не туда.
      setHistory([]);
      setFuture([]);
      await reload();
      onChanged();
    } catch (cause) {
      toast.error((cause as Error).message);
    }
  }

  function select(position: Position, extend = false) {
    position = {
      r: Math.max(0, Math.min(position.r, size.rows - 1)),
      c: Math.max(0, Math.min(position.c, size.cols - 1))
    };
    setBarDraft(null);
    setSelection((was) =>
      extend && was
        ? { anchor: was.anchor, focus: position }
        : { anchor: position, focus: position }
    );
  }

  function commit(position: Position, draft: string, then: "down" | "right" | "left" | "stay") {
    const before = inputs.get(keyOf(position)) ?? "";
    setEditing(null);
    if (draft !== before) void save([{ ...position, input: draft }]);
    // «На месте» — это потеря фокуса: человек нажал другую клетку или строку
    // формулы. Выбор и фокус тогда остаются там, куда он нажал. Прежде выбор
    // возвращался на правленую клетку, и чтобы перейти, нажимать приходилось
    // дважды, а протяжка начиналась не с той клетки.
    if (then === "stay") return;
    closedByKey.current = true;
    select(
      then === "down" ? { r: position.r + 1, c: position.c } : { r: position.r, c: Math.max(0, position.c + (then === "left" ? -1 : 1)) }
    );
    gridRef.current?.focus();
  }

  /**
   * Enter в строке формулы: записать и опуститься на клетку ниже. Свой путь, не
   * через commit: отметка «закрыто клавишей» — про поле в клетке, и, оставшись
   * от строки формулы, она глотала следующую правку клетки. И потеря фокуса,
   * которая следует за переходом в лист, второй раз уже не пишет.
   */
  function commitBar(position: Position) {
    barHandled.current = true;
    const draft = barDraft ?? inputs.get(keyOf(position)) ?? "";
    setBarDraft(null);
    if (draft !== (inputs.get(keyOf(position)) ?? "")) void save([{ ...position, input: draft }]);
    select({ r: position.r + 1, c: position.c });
    gridRef.current?.focus();
  }

  function clearSelection() {
    if (!box) return;
    const cells = positionsIn(box)
      .filter((position) => inputs.has(keyOf(position)))
      .map((position) => ({ ...position, input: "" }));
    if (cells.length) void save(cells);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (hidden || editing || !selected) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const move = (dr: number, dc: number) => {
      event.preventDefault();
      select(
        {
          r: Math.max(0, Math.min(size.rows - 1, selected.r + dr)),
          c: Math.max(0, Math.min(size.cols - 1, selected.c + dc))
        },
        event.shiftKey && event.key !== "Tab"
      );
    };
    if (event.key === "ArrowDown") return move(1, 0);
    if (event.key === "ArrowUp") return move(-1, 0);
    if (event.key === "ArrowRight") return move(0, 1);
    if (event.key === "ArrowLeft") return move(0, -1);
    if (event.key === "Tab" && (event.shiftKey ? selected.c === 0 : selected.c === size.cols - 1)) return;
    if (event.key === "Tab") return move(0, event.shiftKey ? -1 : 1);
    if (ctrl && ["KeyZ", "KeyY"].includes(event.code)) {
      event.preventDefault();
      replay(event.shiftKey || event.code === "KeyY");
      return;
    }
    if (event.code === "Space" && (ctrl || event.shiftKey)) {
      event.preventDefault();
      setSelection(ctrl
        ? { anchor: { r: 0, c: selected.c }, focus: { r: size.rows - 1, c: selected.c } }
        : { anchor: { r: selected.r, c: 0 }, focus: { r: selected.r, c: size.cols - 1 } });
      return;
    }
    if (ctrl && (event.code === "KeyA" || event.key.toLowerCase() === "a")) {
      event.preventDefault();
      setSelection({ anchor: { r: 0, c: 0 }, focus: { r: size.rows - 1, c: size.cols - 1 } });
      return;
    }
    // Ctrl+C и Ctrl+X — через события буфера ниже: так браузер сам кладёт текст.
    if (ctrl) return;
    if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      setEditing({ position: selected, draft: inputs.get(keyOf(selected)) ?? "" });
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      clearSelection();
      return;
    }
    if (event.key.length === 1 && !event.altKey) {
      event.preventDefault();
      setEditing({ position: selected, draft: event.key });
    }
  }

  function onCopy(event: React.ClipboardEvent<HTMLDivElement>) {
    if (hidden || editing || !box) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", selectionAsText(box, inputs));
  }

  function onCut(event: React.ClipboardEvent<HTMLDivElement>) {
    if (hidden || editing || !box) return;
    onCopy(event);
    clearSelection();
  }

  function onPaste(event: React.ClipboardEvent<HTMLDivElement>) {
    if (hidden || editing || !box) return;
    const text = event.clipboardData.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    const grid = gridFromClipboard(text);
    const cells: Cell[] = [];
    // Одна клетка в буфере и выделен диапазон — заполнить им весь диапазон,
    // как в Excel. Иначе — блок с верхнего левого угла выделения.
    if (grid.length === 1 && grid[0].length === 1) {
      for (const position of positionsIn(box)) cells.push({ ...position, input: grid[0][0] });
    } else {
      grid.forEach((line, dr) =>
        line.forEach((input, dc) => cells.push({ r: box.top + dr, c: box.left + dc, input }))
      );
    }
    if (cells.length) void save(cells);
  }

  const values = useMemo(() => evaluateFreeGrid(inputs, freeValue), [inputs]);
  const ambiguous = useMemo(() => firstAmbiguous(inputs), [inputs]);
  const stats =
    box && (box.bottom > box.top || box.right > box.left) ? selectionStats(box, values) : null;

  const pageSize = size.rows * size.cols > 12000 ? Math.max(20, Math.floor(6000 / size.cols)) : size.rows;
  const startRow = Math.floor((selected?.r ?? 0) / Math.max(1, pageSize)) * pageSize;
  const rows = Array.from({ length: Math.min(pageSize, size.rows - startRow) }, (_, index) => startRow + index);
  const cols = Array.from({ length: size.cols }, (_, index) => index);
  const address = selected ? `${columnLetter(selected.c)}${selected.r + 1}` : "";
  const barValue = barDraft ?? (selected ? (inputs.get(keyOf(selected)) ?? "") : "");
  const references = useMemo(() => referenceBoxes(editing?.draft ?? barValue), [editing, barValue]);
  const dependents = useMemo(() => {
    const keys = new Set<string>();
    if (selected && !hidden) {
      for (const [key, input] of inputs) {
        if (referenceBoxes(input).some((range) => inBox(range, selected.r, selected.c)))
          keys.add(key);
      }
    }
    return keys;
  }, [selected, hidden, inputs]);

  const layout = useMemo(() => monthLayout(inputs, size.rows, size.cols), [inputs, size]);
  const view = mode ?? (phone ? "month" : "grid");
  const monthly = layout && view === "month";
  useEffect(() => {
    if (!selected || monthly || !gridRef.current) return;
    const container = gridRef.current;
    const cell = container.querySelector<HTMLElement>(
      '[aria-selected="true"][data-cell="' + columnLetter(selected.c) + (selected.r + 1) + '"]'
    );
    if (!cell) return;
    const outer = container.getBoundingClientRect(),
      inner = cell.getBoundingClientRect();
    const left =
      outer.left +
      (selected.c === 0 || !freeze ? 0 : (container.querySelector("tbody td")?.clientWidth ?? 0)) +
      (container.querySelector("tbody th")?.clientWidth ?? 40);
    const header = freeze ? (layout?.header ?? 0) : -1;
    const top =
      outer.top +
      (container.querySelector("thead")?.clientHeight ?? 30) +
      (container.querySelector(`tbody tr:nth-child(${header + 1})`)?.clientHeight ?? 0);
    if (inner.right > outer.right) container.scrollLeft += inner.right - outer.right + 3;
    else if (inner.left < left && (!freeze || selected.c > 0))
      container.scrollLeft -= left - inner.left;
    if (inner.bottom > outer.bottom) container.scrollTop += inner.bottom - outer.bottom + 4;
    else if (inner.top < top && selected.r !== header) container.scrollTop -= top - inner.top;
  }, [selected, monthly, layout, freeze]);
  return (
    <div className="min-w-0 space-y-2" data-testid="free-sheet">
      {!hidden && <CalculationReview inputs={inputs} values={values} version="2.19.14" />}
      {!hidden && <CalculationReview inputs={inputs} values={values} version="2.19.13" />}
      {ambiguous && !hidden && (
        <div role="status" className="space-y-2 rounded-xl border bg-card p-3 text-sm">
          <strong className="break-all">
            {columnLetter(ambiguous.c)}{ambiguous.r + 1} · {ambiguous.input}
          </strong>
          <p>{words.ambiguous}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void save([{ r: ambiguous.r, c: ambiguous.c, input: "'" + ambiguous.input }])}
            >
              {words.asText}
            </Button>
            {ambiguous.numeric === null ? (
              <p>{words.unsafe}</p>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="h-auto min-h-11 max-w-full whitespace-normal break-all"
                onClick={() => void save([{ r: ambiguous.r, c: ambiguous.c, input: "=" + ambiguous.input }])}
              >
                {words.asNumber} · {ambiguous.numeric}
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {layout && (
          <Segmented
            ariaLabel={t("wb.view")}
            options={[
              { value: "grid", label: t("wb.gridMode") },
              { value: "month", label: t("wb.monthMode") }
            ]}
            value={view}
            onChange={setMode}
            className="min-w-0 max-sm:w-full"
          />
        )}
        {!monthly && !hidden && (
          <details className="group min-w-0 rounded-lg bg-card px-3 text-sm open:w-full">
            <summary className="cursor-pointer py-2.5 font-medium">{t("wb.actions")}</summary>
            <div className="flex flex-wrap gap-1 pb-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className={QUIET_BUTTON}
                onClick={() =>
                  void act({ action: "resizeFree", rows: size.rows + 10, cols: size.cols })
                }
              >
                <Plus className="size-4" />
                {t("wb.addRows")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className={QUIET_BUTTON}
                onClick={() =>
                  void act({ action: "resizeFree", rows: size.rows, cols: size.cols + 1 })
                }
              >
                <Plus className="size-4" />
                {t("wb.addCol")}
              </Button>
              {selected ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={QUIET_BUTTON}
                    onClick={() => void act({ action: "insertFreeRow", index: selected.r })}
                    data-testid="free-insert-row"
                  >
                    <Rows3 className="size-4" />
                    {t("wb.insertRow")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={QUIET_BUTTON}
                    onClick={() => void act({ action: "insertFreeCol", index: selected.c })}
                  >
                    <Columns3 className="size-4" />
                    {t("wb.insertCol")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={QUIET_BUTTON}
                    onClick={() => void act({ action: "removeFreeRow", index: selected.r })}
                  >
                    <Rows3 className="size-4" />
                    {t("wb.removeRow", { row: selected.r + 1 })}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={QUIET_BUTTON}
                    onClick={() => void act({ action: "removeFreeCol", index: selected.c })}
                  >
                    <Columns3 className="size-4" />
                    {t("wb.removeCol", { col: columnLetter(selected.c) })}
                  </Button>
                </>
              ) : null}
            </div>
          </details>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={QUIET_BUTTON}
          disabled={hidden || history.length === 0}
          onClick={() => replay(false)}
          data-testid="free-undo"
        >
          <Undo2 className="size-4" />
          {t("wb.undo")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={QUIET_BUTTON}
          disabled={hidden || future.length === 0}
          onClick={() => replay(true)}
          data-testid="free-redo"
        >
          <Redo2 className="size-4" /> {words.redo}
        </Button>
        <label className="inline-flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" checked={precise} onChange={(e) => setPrecise(e.target.checked)} />
          {words.precision}
        </label>
        {!monthly && (
          <label className="inline-flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={freeze} onChange={(e) => setFreeze(e.target.checked)} />
            {words.freeze}
          </label>
        )}
      </div>

      {monthly ? (
        <ExcelMonth
          layout={layout}
          inputs={inputs}
          values={values}
          save={save}
          number={number}
          hidden={hidden}
        />
      ) : (
        <>
          {/* Строка формулы: в клетке видно посчитанное, здесь — что в ней на
          самом деле, и это можно править, не открывая клетку. */}
          <div className="flex items-center gap-2 rounded-lg border bg-card px-2 py-1.5">
            <span
              className="min-w-12 rounded bg-muted px-2 py-1 text-center text-xs font-semibold tabular-nums text-muted-foreground"
              data-testid="free-address"
            >
              {address || "—"}
            </span>
            <span className="text-sm italic text-muted-foreground">fx</span>
            <input
              className="h-8 min-w-0 flex-1 bg-transparent px-1 text-sm outline-none disabled:opacity-60"
              disabled={!selected || hidden}
              value={hidden ? "" : barValue}
              aria-label={t("wb.formulaBar", { cell: address })}
              placeholder={selected ? t("wb.formulaBarHint") : t("wb.formulaBarPick")}
              data-testid="free-formula-bar"
              onChange={(event) => setBarDraft(event.target.value)}
              onKeyDown={(event) => {
                if (!selected) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitBar(selected);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  barHandled.current = true;
                  setBarDraft(null);
                  gridRef.current?.focus();
                }
              }}
              onBlur={() => {
                if (barHandled.current) {
                  barHandled.current = false;
                  return;
                }
                if (!selected || barDraft === null) return;
                const draft = barDraft;
                setBarDraft(null);
                if (draft !== (inputs.get(keyOf(selected)) ?? "")) {
                  void save([{ ...selected, input: draft }]);
                }
              }}
            />
          </div>

          {pageSize < size.rows && <div className="flex items-center justify-center gap-3 text-sm">
            <Button type="button" variant="outline" aria-label={t("wb.prevRows")} disabled={!startRow} onClick={() => select({ r: startRow - pageSize, c: selected?.c ?? 0 })}>↑</Button>
            <span aria-live="polite">{startRow + 1}–{startRow + rows.length} / {size.rows}</span>
            <Button type="button" variant="outline" aria-label={t("wb.nextRows")} disabled={startRow + pageSize >= size.rows} onClick={() => select({ r: startRow + pageSize, c: selected?.c ?? 0 })}>↓</Button>
          </div>}
          <div
            ref={gridRef}
            tabIndex={0}
            onFocus={event => {
              if (!selected && !hidden && event.target === event.currentTarget && event.currentTarget.matches(":focus-visible")) select({ r: 0, c: 0 });
            }}
            onKeyDown={onKeyDown}
            onCopy={onCopy}
            onCut={onCut}
            onPaste={onPaste}
            className="max-h-[max(18rem,61dvh)] select-none overflow-auto rounded-lg border bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="free-grid"
          >
            <table className="min-w-full border-separate border-spacing-0 text-sm tabular-nums">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-30 h-7 w-10 min-w-10 border-b border-r bg-muted px-2 py-1" />
                  {cols.map((c) => (
                    <th
                      key={c}
                      scope="col"
                      className={cn(
                        "sticky top-0 z-20 min-w-28 cursor-pointer border-b border-r bg-muted px-2 py-1 text-center text-xs font-semibold text-muted-foreground",
                        c === 0 && "left-10 z-30",
                        box && c >= box.left && c <= box.right && "bg-secondary text-foreground"
                      )}
                      // Нажатие на букву — весь столбец, как в Excel.
                      onClick={(event) => {
                        setBarDraft(null);
                        setSelection((was) => ({
                          anchor: event.shiftKey && was ? { r: 0, c: was.anchor.c } : { r: 0, c },
                          focus: { r: size.rows - 1, c }
                        }));
                        gridRef.current?.focus();
                      }}
                    >
                      {columnLetter(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r}>
                    <th
                      scope="row"
                      className={cn(
                        "sticky left-0 z-10 cursor-pointer border-b border-r bg-muted px-2 py-1 text-right text-xs font-semibold text-muted-foreground",
                        freeze && (layout?.header ?? 0) === r && "top-7 z-20",
                        box && r >= box.top && r <= box.bottom && "bg-secondary text-foreground"
                      )}
                      // Нажатие на номер — вся строка.
                      onClick={(event) => {
                        setBarDraft(null);
                        setSelection((was) => ({
                          anchor: event.shiftKey && was ? { r: was.anchor.r, c: 0 } : { r, c: 0 },
                          focus: { r, c: size.cols - 1 }
                        }));
                        gridRef.current?.focus();
                      }}
                    >
                      {r + 1}
                    </th>
                    {cols.map((c) => {
                      const key = `${r}|${c}`;
                      const input = inputs.get(key) ?? "";
                      const shown = values.get(key);
                      const isFocus = selected?.r === r && selected?.c === c;
                      const isInRange = !!box && inBox(box, r, c) && !isFocus;
                      const isEditing = editing?.position.r === r && editing.position.c === c;
                      const numeric = shown?.value !== null && shown?.value !== undefined;
                      return (
                        <td
                          key={c}
                          data-cell={`${columnLetter(c)}${r + 1}`}
                          aria-selected={isFocus || isInRange}
                          className={cn(
                            "relative h-9 max-w-[16rem] border-b border-r px-2",
                            numeric ? "text-right" : "text-left",
                            freeze && c === 0 && "sticky left-10 z-[5] bg-card font-medium",
                            freeze &&
                              (layout?.header ?? 0) === r &&
                              "sticky top-7 z-10 bg-muted py-2 font-semibold",
                            freeze && (layout?.header ?? 0) === r && c === 0 && "z-20",
                            !hidden &&
                              !isFocus &&
                              references.some((range) => inBox(range, r, c)) &&
                              "outline outline-2 -outline-offset-2 outline-primary bg-primary/10",
                            !isFocus &&
                              dependents.has(key) &&
                              "outline-dashed outline-2 -outline-offset-2 outline-success",
                            input.startsWith("=") && "text-primary",
                            numeric && shown!.value! < 0 && "text-destructive",
                            shown?.error && "text-destructive",
                            isInRange && "bg-primary/10",
                            isFocus && "outline outline-2 -outline-offset-2 outline-primary"
                          )}
                          title={
                            hidden
                              ? undefined
                              : shown?.error
                                ? t("wb.formulaError")
                                : input.startsWith("=")
                                  ? input
                                  : undefined
                          }
                          onPointerDown={(event) => {
                            if (event.button !== 0 || isEditing || hidden) return;
                            dragging.current = event.pointerType === "mouse";
                            select({ r, c }, event.shiftKey);
                            gridRef.current?.focus();
                          }}
                          onPointerMove={(event) => {
                            if (!dragging.current || !(event.buttons & 1)) return;
                            if (isFocus) return;
                            setSelection((was) =>
                              was ? { anchor: was.anchor, focus: { r, c } } : was
                            );
                          }}
                          onDoubleClick={() =>
                            !hidden && setEditing({ position: { r, c }, draft: input })
                          }
                        >
                          {isEditing && !hidden ? (
                            <input
                              autoFocus
                              className="absolute inset-0 w-full bg-card px-2 text-sm outline-none ring-2 ring-inset ring-foreground"
                              value={editing.draft}
                              aria-label={`${columnLetter(c)}${r + 1}`}
                              onChange={(event) =>
                                setEditing({ position: { r, c }, draft: event.target.value })
                              }
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  commit({ r, c }, editing.draft, "down");
                                } else if (event.key === "Tab") {
                                  event.preventDefault();
                                  commit({ r, c }, editing.draft, event.shiftKey ? "left" : "right");
                                } else if (event.key === "Escape") {
                                  event.preventDefault();
                                  closedByKey.current = true;
                                  setEditing(null);
                                  gridRef.current?.focus();
                                }
                              }}
                              onBlur={() => {
                                if (closedByKey.current) {
                                  closedByKey.current = false;
                                  return;
                                }
                                commit({ r, c }, editing.draft, "stay");
                              }}
                            />
                          ) : (
                            <span
                              className={cn(
                                "block",
                                numeric
                                  ? "whitespace-nowrap"
                                  : "min-w-24 max-w-48 whitespace-normal [overflow-wrap:anywhere]"
                              )}
                            >
                              {hidden && input
                                ? "••••"
                                : shown?.error
                                  ? "#!"
                                  : numeric
                                    ? number(shown!.value!)
                                    : input.replace(/^'/, "")}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!hidden && selected && (references.length > 0 || dependents.size > 0) && (
            <div className="flex flex-wrap gap-3 text-xs" role="status">
              <span className="border-b-2 border-primary">
                {words.references} · {references.length}
              </span>
              <span className="border-b-2 border-dashed border-success">
                {words.dependents} · {dependents.size}
              </span>
              {values.get(keyOf(selected))?.text === "cycle" && (
                <span className="text-destructive">
                  {words.cycle} · {address}
                </span>
              )}
            </div>
          )}
          {/* Строка состояния, как в Excel: сумма выделенного — ради неё лист
          чаще всего и открывают. */}
          <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span data-testid="free-stats" className="tabular-nums">
              {stats && !hidden
                ? t("wb.stats", {
                    sum: number(stats.sum),
                    average: number(stats.average),
                    count: stats.count
                  })
                : null}
            </span>
            <span>{t("wb.gridTip")}</span>
          </div>
        </>
      )}
    </div>
  );
}
