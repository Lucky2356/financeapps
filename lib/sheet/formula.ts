// Формула в ячейке таблицы бюджета.
//
// Человек переносит сюда таблицу из Excel и печатает так, как привык там:
// «20000», «20 000», «1 500,50», «20000+1500», «=СУММ(1000;2000)», «=SUM(1;2)»,
// «15%» от чего-то вряд ли, но «=45000*13%» — вполне. Всё это считается здесь.
//
// Ссылок на другие ячейки нет нарочно: то, ради чего в Excel пишут ссылки, —
// «Остаток = Итог прошлого месяца», «Итог = СУММ(...)», — таблица считает сама.
// А ссылка вида B7 в приложении, где столбцы двигаются и прячутся, ломалась бы
// молча.

import Decimal from "decimal.js-light";

export type FormulaResult = { ok: true; value: number } | { ok: false; error: string };
export type CalculationMode = "current" | "2.19.13" | "2.19.14";

// Keep intermediate products, rates and partial sums in decimal notation.
// Never change the global Decimal options used by charts.
const SheetDecimal = Decimal.clone({ precision: 42, rounding: Decimal.ROUND_HALF_UP });
type Scalar = number | Decimal;
const decimal = (n: Scalar) => typeof n === "number" ? new SheetDecimal(n) : n;
const native = (n: Scalar) => typeof n === "number" ? n : n.toNumber();

/**
 * Округлить до `digits` знаков, как Excel: половина — от нуля. Через запись
 * числа, а не умножением: 1,005 в двоичном виде чуть меньше себя, и
 * Math.round(1,005 × 100) давал 1,00 вместо 1,01, а −0,125 — −0,12 вместо −0,13.
 */
export function roundHalfAway(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return value;
  if (Number.isSafeInteger(value) && digits >= 0) return value;
  // Trimming binary noise to 15 digits must not discard real cents.
  const magnitude = Math.abs(value);
  const clean = magnitude >= 1e13 ? magnitude : Number(magnitude.toPrecision(15));
  const scaled = Math.round(shiftDecimal(clean, digits));
  const result = shiftDecimal(scaled, -digits);
  return result === 0 ? 0 : Math.sign(value) * result;
}

/**
 * Умножить на 10^by через запись числа, без ошибки двоичной дроби.
 *
 * Порядок прибавляется к уже имеющемуся, а не дописывается вторым «e»:
 * очень малые и очень большие числа JavaScript пишет сам в виде «5.55e-17»,
 * и прежнее «5.55e-17e2» было NaN. Так «0,1+0,2−0,3» (остаток 5,55e-17 от
 * двоичных дробей) превращал итог месяца в «не число» — а за ним и все
 * следующие месяцы, куда итог переносится остатком.
 */
function shiftDecimal(value: number, by: number): number {
  const [mantissa, exponent = "0"] = String(value).split("e");
  return Number(`${mantissa}e${Number(exponent) + by}`);
}

class FormulaError extends Error {}

// From 2^46 onward adjacent doubles are more than one cent apart.
// Keep exact integers, but never silently turn a fractional amount into one.
const CENT_LIMIT = 2 ** 46;
export function sheetNumber(raw: string): number | null {
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  if (value !== 0 && Math.abs(value) < CENT_LIMIT) return value;
  if (!Number.isSafeInteger(value)) return null;
  const [mantissa, exponent = "0"] = raw.split(/[eE]/);
  const significant = mantissa.replace(/[+-]/, "").replace(".", "").replace(/0+$/, "");
  if (value === 0) return significant === "" ? 0 : null;
  const decimal = mantissa.replace(/[+-]/, "").split(".")[0].length + Number(exponent);
  return significant.length > decimal ? null : value;
}

function checked(value: number, left: number, right: number) {
  if (
    !Number.isFinite(value) ||
    (Math.abs(value) >= CENT_LIMIT &&
      (!Number.isSafeInteger(value) || !Number.isInteger(left) || !Number.isInteger(right)))
  )
    throw new FormulaError("Недостаточно точности для расчёта");
  return value;
}

// At 40 trillion the binary step is 0.0078125. Adding three cents separately
// and subtracting the original amount used to leave only 0.0234375. Scale
// through the decimal spelling rather than multiplying the binary value.
function previousSum(left: number, right: number, mode: CalculationMode): number {
  if (mode === "2.19.14" && !(Number.isInteger(left) && Number.isInteger(right))) {
    const a = shiftDecimal(left, 2);
    const b = shiftDecimal(right, 2);
    if (Number.isSafeInteger(a) && Number.isSafeInteger(b) && Number.isSafeInteger(a + b))
      return checked(shiftDecimal(a + b, -2), left, right);
  }
  return checked(left + right, left, right);
}

function safeDecimal(result: Decimal, left: Scalar, right: Scalar): Decimal {
  if (result.abs().gte(CENT_LIMIT) &&
      (!result.isInteger() || !decimal(left).isInteger() || !decimal(right).isInteger() ||
       result.abs().gt(Number.MAX_SAFE_INTEGER))) {
    throw new FormulaError("Недостаточно точности для расчёта");
  }
  return result;
}

function add(left: Scalar, right: Scalar, mode: CalculationMode): Scalar {
  if (mode !== "current") return previousSum(native(left), native(right), mode);
  if (typeof left === "number" && typeof right === "number" &&
      Number.isInteger(left) && Number.isInteger(right)) return checked(left + right, left, right);
  return safeDecimal(decimal(left).plus(right), left, right);
}

function product(left: Scalar, right: Scalar, divide: boolean, mode: CalculationMode): Scalar {
  if (divide && (typeof right === "number" ? right === 0 : right.isZero()))
    throw new FormulaError("Деление на ноль");
  if (mode !== "current") {
    const a = native(left), b = native(right);
    return checked(divide ? a / b : a * b, a, b);
  }
  return safeDecimal(divide ? decimal(left).div(right) : decimal(left).times(right), left, right);
}

function rounded(n: Scalar, places: number): number {
  const digits = Math.trunc(places);
  if (digits > 324) return native(n);
  if (digits < -16) return 0;
  const scale = new SheetDecimal(`1e${digits}`);
  // Leave six guard digits for truncated repeating quotients before rounding a tie.
  return decimal(n).times(scale).toSignificantDigits(36).toDecimalPlaces(0).div(scale).toNumber();
}

export function selectionTotals(values: number[]) {
  const total = values.reduce<Scalar>((sum, n) => add(sum, n, "current"), 0);
  return { sum: rounded(total, 2), average: rounded(decimal(total).div(values.length), 2) };
}

const negate = (n: Scalar) => typeof n === "number" ? -n : n.negated();
const FUNCTION_NAMES = /^(SUM|СУММ|MIN|МИН|MAX|МАКС|AVERAGE|СРЗНАЧ|COUNT|СЧЁТ|СЧЕТ|ABS|ROUND|ОКРУГЛ)$/;

function callFunction(name: string, args: Scalar[], mode: CalculationMode): Scalar {
  if (/^(COUNT|СЧЁТ|СЧЕТ)$/.test(name)) return args.length;
  if (/^(SUM|СУММ|AVERAGE|СРЗНАЧ)$/.test(name)) {
    const total = args.reduce<Scalar>((sum, n) => add(sum, n, mode), 0);
    return /^(SUM|СУММ)$/.test(name) ? total : product(total, args.length, true, mode);
  }
  if (/^(MIN|МИН|MAX|МАКС)$/.test(name)) {
    const maximum = name === "MAX" || name === "МАКС";
    return args.length ? args.reduce((best, n) =>
      (typeof best === "number" && typeof n === "number" ? best < n : decimal(best).lt(n)) === maximum
        ? n : best) : 0;
  }
  if (mode === "current" && args.length > (name === "ABS" ? 1 : 2))
    throw new FormulaError("Слишком много аргументов");
  const [value, places = 0] = args;
  if (value === undefined) throw new FormulaError("Нужно число");
  if (name === "ABS") return typeof value === "number" ? Math.abs(value) : value.abs();
  return checked(mode === "current" ? rounded(value, native(places)) :
    roundHalfAway(native(value), native(places)), 0, 0);
}

type Token =
  | { kind: "number"; value: number; raw: string }
  | { kind: "ref"; values: readonly number[]; text: boolean }
  | { kind: "op"; value: "+" | "-" | "*" | "/" }
  | { kind: "percent" }
  | { kind: "open" }
  | { kind: "close" }
  | { kind: "sep" }
  | { kind: "name"; value: string };

export type FormulaReference = { values: readonly number[]; text: boolean };

function tokenize(source: string, references: readonly FormulaReference[]): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  let nextRef = 0;
  while (at < source.length) {
    const char = source[at];
    if (char === "@" && references[nextRef]) {
      tokens.push({ kind: "ref", ...references[nextRef++] });
      at++;
      continue;
    }
    if (/\s/.test(char)) {
      at += 1;
      continue;
    }
    // «=SUM(1, 2)» — запятая с пробелом за ней разделяет числа (так пишут в
    // английском Excel), а не десятичная: иначе выходило 1,2 вместо 3.
    if (
      char === "," &&
      (/\s|@/.test(source[at + 1] ?? "") ||
        tokens.at(-1)?.kind === "ref" ||
        tokens.at(-1)?.kind === "close")
    ) {
      tokens.push({ kind: "sep" });
      at += 1;
      continue;
    }
    if (/[0-9.,]/.test(char)) {
      // Число: цифры, пробелы-разделители тысяч внутри («20 000»), десятичная
      // запятая или точка. Пробел — часть числа, только если за ним цифра.
      let raw = "";
      while (at < source.length) {
        const next = source[at];
        if (/[0-9]/.test(next)) raw += next;
        else if (next === "," && /\s|@/.test(source[at + 1] ?? "")) break;
        else if (next === "," || next === ".") raw += ".";
        else if (/\s/.test(next) && /[0-9]/.test(source[at + 1] ?? "")) {
          /* разделитель тысяч */
        } else break;
        at += 1;
      }
      if ((raw.match(/\./g) ?? []).length > 1) throw new FormulaError(`Непонятное число «${raw}»`);
      if (/[eE]/.test(source[at] ?? "")) {
        const exponent = /^[eE][+-]?\d+/.exec(source.slice(at))?.[0];
        if (exponent) {
          raw += exponent;
          at += exponent.length;
        }
      }
      const value = sheetNumber(raw);
      if (value === null) throw new FormulaError(`Непонятное число «${raw}»`);
      tokens.push({ kind: "number", value, raw });
      continue;
    }
    if ("+-*/".includes(char)) {
      tokens.push({ kind: "op", value: char as "+" | "-" | "*" | "/" });
      at += 1;
      continue;
    }
    if (char === "×" || char === "x" || char === "х") {
      tokens.push({ kind: "op", value: "*" });
      at += 1;
      continue;
    }
    if (char === "÷" || char === ":") {
      tokens.push({ kind: "op", value: "/" });
      at += 1;
      continue;
    }
    if (char === "−" || char === "–") {
      tokens.push({ kind: "op", value: "-" });
      at += 1;
      continue;
    }
    if (char === "%") {
      tokens.push({ kind: "percent" });
      at += 1;
      continue;
    }
    if (char === "(") {
      tokens.push({ kind: "open" });
      at += 1;
      continue;
    }
    if (char === ")") {
      tokens.push({ kind: "close" });
      at += 1;
      continue;
    }
    if (char === ";") {
      tokens.push({ kind: "sep" });
      at += 1;
      continue;
    }
    if (/[A-Za-zА-Яа-яЁё]/.test(char)) {
      let name = "";
      while (at < source.length && /[A-Za-zА-Яа-яЁё]/.test(source[at])) {
        name += source[at];
        at += 1;
      }
      tokens.push({ kind: "name", value: name.toUpperCase() });
      continue;
    }
    if (char === "₽") {
      at += 1;
      continue;
    }
    throw new FormulaError(`Непонятный знак «${char}»`);
  }
  return tokens;
}

/** Разбор сверху вниз: выражение → слагаемые → множители → число/скобки/функция. */
function parse(tokens: Token[], mode: CalculationMode): Scalar {
  let at = 0;
  const peek = () => tokens[at];

  function expression(): Scalar {
    let value = term();
    for (;;) {
      const token = peek();
      if (token?.kind !== "op" || (token.value !== "+" && token.value !== "-")) return value;
      at += 1;
      const right = term();
      value = add(value, token.value === "+" ? right : negate(right), mode);
    }
  }

  function term(): Scalar {
    let value = factor();
    for (;;) {
      const token = peek();
      if (token?.kind !== "op" || (token.value !== "*" && token.value !== "/")) return value;
      at += 1;
      const right = factor();
      value = product(value, right, token.value === "/", mode);
    }
  }

  function factor(): Scalar {
    const token = peek();
    if (!token) throw new FormulaError("Формула оборвалась");
    if (token.kind === "op" && (token.value === "-" || token.value === "+")) {
      at += 1;
      const value = factor();
      return token.value === "-" ? negate(value) : value;
    }
    let value: Scalar;
    if (token.kind === "number") {
      at += 1;
      value = mode === "current" && /[.eE]/.test(token.raw) && token.value !== 0
        ? new SheetDecimal(token.raw) : token.value;
    } else if (token.kind === "ref") {
      if (token.text || token.values.length > 1) throw new FormulaError("Нужно одно число");
      at++;
      value = token.values[0] ?? 0;
    } else if (token.kind === "open") {
      at += 1;
      value = expression();
      if (peek()?.kind !== "close") throw new FormulaError("Не хватает «)»");
      at += 1;
    } else if (token.kind === "name") {
      if (!FUNCTION_NAMES.test(token.value)) throw new FormulaError(`Неизвестная функция «${token.value}»`);
      at += 1;
      if (peek()?.kind !== "open") throw new FormulaError(`После ${token.value} нужна «(»`);
      at += 1;
      const args: Scalar[] = [];
      const aggregate = /^(SUM|СУММ|MIN|МИН|MAX|МАКС|AVERAGE|СРЗНАЧ|COUNT|СЧЁТ|СЧЕТ)$/.test(
        token.value
      );
      const argument = () => {
        // Grouping a reference keeps its type. Arithmetic, even (A1)+0,
        // instead evaluates the argument as a number.
        if (aggregate) {
          let cursor = at;
          while (tokens[cursor]?.kind === "open") cursor++;
          const ref = tokens[cursor];
          if (ref?.kind === "ref") {
            let depth = cursor - at;
            cursor++;
            while (depth && tokens[cursor]?.kind === "close") {
              depth--;
              cursor++;
            }
            const following = tokens[cursor]?.kind;
            if (!depth && (following === "sep" || following === "close")) {
              for (const n of ref.values) args.push(n);
              at = cursor;
              return;
            }
          }
        }
        args.push(expression());
      };
      if (peek()?.kind !== "close") {
        argument();
        while (peek()?.kind === "sep") {
          at += 1;
          argument();
        }
      }
      if (peek()?.kind !== "close") throw new FormulaError("Не хватает «)»");
      at += 1;
      value = callFunction(token.value, args, mode);
    } else {
      throw new FormulaError("Лишний знак в формуле");
    }
    while (peek()?.kind === "percent") {
      at += 1;
      value = product(value, 100, true, mode);
    }
    return value;
  }

  const value = expression();
  if (at < tokens.length) throw new FormulaError("Лишнее в конце формулы");
  return value;
}

/**
 * Посчитать ввод ячейки. Пустой ввод — null (ячейки нет), а не ноль: пустая
 * клетка и клетка с нулём в таблице различаются.
 */
export function evaluate(
  input: string,
  freeRefs?: readonly FormulaReference[],
  mode: CalculationMode = "current"
): FormulaResult | null {
  const trimmed = input.replace(/ /g, " ").trim();
  if (!trimmed) return null;
  const source = trimmed.startsWith("=") ? trimmed.slice(1) : trimmed;
  if (!source.trim()) return null;
  try {
    const result = parse(tokenize(source, freeRefs ?? []), mode);
    const value = native(result);
    if (!Number.isFinite(value)) return { ok: false, error: "Не число" };
    if (value === 0 && typeof result !== "number" && !result.isZero())
      throw new FormulaError("Недостаточно точности для расчёта");
    // Budget cells book money in cents. A free sheet can contain rates and ratios.
    if (freeRefs) return { ok: true, value };
    return { ok: true, value: mode === "current" ? rounded(result, 2) : roundHalfAway(value) };
  } catch (cause) {
    return {
      ok: false,
      error: cause instanceof FormulaError ? cause.message : "Не получилось посчитать"
    };
  }
}

/** Формула ли это (показывать ли «=…» в строке ввода), или просто число. */
export function isFormula(input: string): boolean {
  const trimmed = input.trim();
  return trimmed.startsWith("=") || /[+*/×÷()%;]|\d\s*[-−]\s*\d/.test(trimmed);
}
