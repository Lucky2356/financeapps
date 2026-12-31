// Свободный лист: ссылки на клетки в формулах.
//
// В бюджетном листе ссылок нет нарочно (см. formula.ts): остаток и итоги он
// считает сам, а его столбцы двигаются и прячутся. Свободный лист — другое:
// это и есть «как в Excel», и без «=A1+B1» и «=СУММ(A1:A10)» он был
// калькулятором в клетках — посчитать итог своего же списка в нём было нельзя.
//
// Ссылка передаётся отдельно от текста, без округления и потери точности.
// Диапазон превращается в список чисел — его и ждут
// СУММ, МИН, МАКС, СРЗНАЧ, СЧЁТ. Пустая клетка в арифметике — ноль, в
// диапазоне не считается, как в Excel. Текст в арифметике — ошибка, в
// диапазоне пропускается.

import { evaluate, type CalculationMode, type FormulaReference } from "@/lib/sheet/formula";

export type FreeShown = { value: number | null; error: boolean; text?: string };

type Position = { r: number; c: number };

/** «A» → 0, «Z» → 25, «AA» → 26. */
export function columnIndex(letters: string): number {
  let index = 0;
  for (const char of letters.toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

/** 0 → «A», 25 → «Z», 26 → «AA». */
export function columnName(index: number): string {
  let name = "";
  let rest = index + 1;
  while (rest > 0) {
    const digit = (rest - 1) % 26;
    name = String.fromCharCode(65 + digit) + name;
    rest = Math.floor((rest - 1) / 26);
  }
  return name;
}

/** Ссылка вида A1, $B$7, AA10 — и диапазон A1:B3. Только латиница, как в Excel. */
const REFERENCE = /(\$?)([A-Za-z]{1,2})(\$?)(\d{1,4})(?::(\$?)([A-Za-z]{1,2})(\$?)(\d{1,4}))?/g;

/** Не часть ли это имени функции или другого слова: «LOG10», «СУММ1». */
function standsAlone(source: string, start: number, end: number, legacy = false): boolean {
  const before = source[start - 1] ?? "";
  const after = source[end] ?? "";
  if (!legacy && before === ".") return false; // 1.E3 is a number, not a reference to E3.
  if (/[A-Za-zА-Яа-яЁё0-9_]/.test(before) || /[A-Za-zА-Яа-яЁё0-9_(]/.test(after)) return false;
  // Ссылка не может стоять сразу за числом или скобкой — между ними нужен
  // знак действия. «=1200 x3» — это «1200 × 3» (x — умножение), а не 1200 и
  // клетка X3: иначе пустая X3 давала «1200 0», и выходило 12 000 вместо 3 600.
  const previous = source.slice(0, start).trimEnd().slice(-1);
  return !/[0-9)]/.test(previous);
}

/** Есть ли в вводе ссылки на клетки — то есть зависит ли он от других. */
export function hasReferences(input: string, legacy = false): boolean {
  if (!input.trim().startsWith("=")) return false;
  for (const match of input.matchAll(REFERENCE)) {
    if (standsAlone(input, match.index, match.index + match[0].length, legacy)) return true;
  }
  return false;
}

/** Highlight ranges without expanding large rectangles into individual keys. */
export function referenceBoxes(input: string) {
  const boxes = [];
  if (!input.trim().startsWith("=")) return [];
  for (const match of input.matchAll(REFERENCE)) {
    if (!standsAlone(input, match.index, match.index + match[0].length)) continue;
    const a = columnIndex(match[2]),
      b = columnIndex(match[6] ?? match[2]);
    const x = Number(match[4]) - 1,
      y = Number(match[8] ?? match[4]) - 1;
    boxes.push({
      left: Math.min(a, b),
      right: Math.max(a, b),
      top: Math.min(x, y),
      bottom: Math.max(x, y)
    });
  }
  return boxes;
}

/** Ввод клетки без ссылок — как и прежде (см. freeValue в sheets.ts). */
export type PlainValue = (input: string) => { value: number | null; error: boolean };

/**
 * Посчитать весь лист. `inputs` — ввод клеток по ключу «r|c». Ответ — что
 * показать в каждой непустой клетке. Цикл (A1 ссылается на B1, B1 — на A1)
 * — ошибка в каждой его клетке, а не зависание.
 */
export function evaluateFreeGrid(
  inputs: ReadonlyMap<string, string>,
  plain: PlainValue,
  mode: CalculationMode = "current"
): Map<string, FreeShown> {
  const legacy = mode === "2.19.13";
  const done = new Map<string, FreeShown>();
  const visiting = new Set<string>();
  const cycles = new Set<string>();
  let remaining = 1_000_000;

  function shown(key: string): FreeShown {
    const ready = done.get(key);
    if (ready) return ready;
    const input = inputs.get(key) ?? "";
    if (!hasReferences(input, legacy)) {
      const result = plain(input);
      done.set(key, result);
      return result;
    }
    if (visiting.has(key)) {
      const path = Array.from(visiting);
      for (const member of path.slice(path.indexOf(key))) cycles.add(member);
      return { value: null, error: true, text: "cycle" };
    }
    if (visiting.size >= 300) return { value: null, error: true };
    visiting.add(key);
    const result = withReferences(input);
    if (cycles.has(key)) result.text = "cycle";
    visiting.delete(key);
    done.set(key, result);
    return result;
  }

  function withReferences(input: string): FreeShown {
    let broken = false;
    if (input.includes("@")) return { value: null, error: true };
    const refs: FormulaReference[] = [];
    const source = input.replace(REFERENCE, (whole, ...parts) => {
      const offset = parts[8] as number;
      if (!standsAlone(input, offset, offset + whole.length, legacy)) return whole;
      const from = { c: columnIndex(parts[1] as string), r: Number(parts[3]) - 1 };
      if (parts[5] === undefined) {
        const cell = shown(`${from.r}|${from.c}`);
        if (cell.error) broken = true;
        refs.push({
          values: cell.value === null ? [] : [cell.value],
          text: cell.value === null && !!inputs.get(`${from.r}|${from.c}`)?.trim()
        });
        return "@";
      }
      const to = { c: columnIndex(parts[5] as string), r: Number(parts[7]) - 1 };
      // Bound the entire recomputation, including repeated large ranges.
      remaining -= (Math.abs(to.r - from.r) + 1) * (Math.abs(to.c - from.c) + 1);
      if (remaining < 0) {
        broken = true;
        return "0";
      }
      const numbers: number[] = [];
      for (let r = Math.min(from.r, to.r); r <= Math.max(from.r, to.r); r += 1) {
        for (let c = Math.min(from.c, to.c); c <= Math.max(from.c, to.c); c += 1) {
          const cell = shown(`${r}|${c}`);
          if (cell.error) broken = true;
          if (cell.value !== null) numbers.push(cell.value);
        }
      }
      refs.push({ values: numbers, text: false });
      return "@";
    });
    if (broken) return { value: null, error: true };
    const result = evaluate(source, refs, mode);
    if (!result) return { value: null, error: false };
    return result.ok ? { value: result.value, error: false } : { value: null, error: true };
  }

  for (const key of inputs.keys()) shown(key);
  return done;
}

/**
 * Сдвинуть ссылки в формуле, когда строку или столбец вставили или убрали —
 * как это делает Excel. Ссылка на убранную строку становится «#ССЫЛКА!»:
 * молча показывать на соседнюю было бы хуже ошибки.
 */
export function shiftReferences(
  input: string,
  axis: "r" | "c",
  index: number,
  delta: 1 | -1
): string {
  if (!hasReferences(input)) return input;
  const move = (position: Position): Position | null => {
    const at = position[axis];
    if (delta === -1 && at === index) return null;
    if (at >= index) return { ...position, [axis]: at + delta };
    return position;
  };
  const write = (dollarC: string, position: Position, dollarR: string) =>
    `${dollarC}${columnName(position.c)}${dollarR}${position.r + 1}`;
  return input.replace(REFERENCE, (whole, ...parts) => {
    const offset = parts[8] as number;
    if (!standsAlone(input, offset, offset + whole.length)) return whole;
    const rawFrom = { c: columnIndex(parts[1] as string), r: Number(parts[3]) - 1 };
    if (parts[5] === undefined) {
      const moved = move(rawFrom);
      return moved ? write(parts[0] as string, moved, parts[2] as string) : "#ССЫЛКА!";
    }
    // Диапазон сжимается, а не ломается, когда убрали строку внутри него или
    // на его краю, — как в Excel. Ломается, только если от него не осталось
    // ничего.
    const rawTo = { c: columnIndex(parts[5] as string), r: Number(parts[7]) - 1 };
    const low = Math.min(rawFrom[axis], rawTo[axis]);
    const high = Math.max(rawFrom[axis], rawTo[axis]);
    let begin = low;
    let end = high;
    if (delta === 1) {
      if (low >= index) begin += 1;
      if (high >= index) end += 1;
    } else {
      if (low > index) begin -= 1;
      if (high >= index) end -= 1;
      if (begin > end) return "#ССЫЛКА!";
    }
    const first = { ...rawFrom, [axis]: begin };
    const last = { ...rawTo, [axis]: end };
    return `${write(parts[0] as string, first, parts[2] as string)}:${write(
      parts[4] as string,
      last,
      parts[6] as string
    )}`;
  });
}
