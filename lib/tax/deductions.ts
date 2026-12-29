// Налоговый вычет: сколько можно вернуть за год.
//
// Лечение, обучение, спорт, обучение детей, взносы на ИИС — за всё это
// государство возвращает 13 % потраченного, но в пределах лимитов и не больше
// уплаченного за год НДФЛ. Люди об этом забывают или думают, что «там копейки»,
// а это до 19 500 ₽ за лечение и ещё 52 000 ₽ за ИИС.
//
// Лимиты — с 2024 года (ст. 219 и 219.1 НК РФ):
//   социальный (лечение, своё обучение, спорт) — 150 000 ₽ вместе;
//   обучение детей — 110 000 ₽ на каждого ребёнка;
//   ИИС типа А — 400 000 ₽ взносов.
// Дорогостоящее лечение лимита не имеет — оно отдельным видом.
// Оценка по базовой ставке. Индивидуальная шкала и право на вычет
// проверяются при подаче декларации.

import { addBooked } from "@/lib/utils";
import Papa from "papaparse";

import { escapeCsvField } from "@/services/export/ExportService";

export const DEDUCTION_KINDS = [
  "MEDICAL",
  "EXPENSIVE_MEDICAL",
  "EDUCATION",
  "SPORT",
  "CHILD_EDUCATION",
  "IIS"
] as const;
export type DeductionKind = (typeof DEDUCTION_KINDS)[number];

export const SOCIAL_LIMIT = 150_000;
export const CHILD_EDUCATION_LIMIT = 110_000;
export const IIS_LIMIT = 400_000;
const TAX_PERCENT = 13;
export const TAX_RATE = TAX_PERCENT / 100;

export function isDeductionKind(value: unknown): value is DeductionKind {
  return typeof value === "string" && (DEDUCTION_KINDS as readonly string[]).includes(value);
}

export type DeductionSpend = {
  id: string;
  date: string;
  amount: number;
  kind: DeductionKind;
  description: string | null;
  category: string;
};

export type DeductionLine = {
  /** SOCIAL — лечение, своё обучение и спорт под одним лимитом. */
  group: "SOCIAL" | "EXPENSIVE_MEDICAL" | "CHILD_EDUCATION" | "IIS";
  spent: number;
  limit: number | null;
  counted: number;
  refund: number;
};

export type DeductionYear = {
  year: number;
  lines: DeductionLine[];
  /** Сколько вернут по расходам без потолка НДФЛ. */
  possible: number;
  /** Уплаченный НДФЛ — потолок возврата. null — неизвестно. */
  taxPaid: number | null;
  refund: number;
  /** Не хватает уплаченного налога, чтобы вернуть всё. */
  cappedByTax: boolean;
};

const round = (value: number) => Math.round(value);

export function deductionYear(input: {
  year: number;
  spends: readonly DeductionSpend[];
  taxPaid: number | null;
  children?: number;
}): DeductionYear {
  const prefix = String(input.year);
  const sum = (kinds: DeductionKind[]) =>
    input.spends
      .filter((spend) => spend.date.startsWith(prefix) && kinds.includes(spend.kind))
      .reduce((total, spend) => addBooked(total, spend.amount), 0);

  const children = Math.max(1, Math.floor(input.children ?? 1));
  const line = (
    group: DeductionLine["group"],
    spent: number,
    limit: number | null
  ): DeductionLine => {
    const counted = limit === null ? spent : Math.min(spent, limit);
    return {
      group,
      spent,
      limit,
      counted,
      refund: Math.floor(Math.round(counted * 100) * TAX_PERCENT / 10_000)
    };
  };
  const socialLimit = input.year >= 2024 ? SOCIAL_LIMIT : 120_000;
  const childLimit = input.year >= 2024 ? CHILD_EDUCATION_LIMIT : 50_000;
  const social: DeductionKind[] = ["MEDICAL", "EDUCATION"];
  if (input.year >= 2022) social.push("SPORT");
  const lines = [
    line("SOCIAL", sum(social), socialLimit),
    line("EXPENSIVE_MEDICAL", sum(["EXPENSIVE_MEDICAL"]), null),
    line("CHILD_EDUCATION", sum(["CHILD_EDUCATION"]), childLimit * children),
    line("IIS", sum(["IIS"]), input.year >= 2015 ? IIS_LIMIT : 0)
  ].filter((entry) => entry.spent > 0);

  // Round the combined estimate once. Allocate any remaining rubles to
  // the largest fractional parts so the lines add up to the exact total.
  const numerator = (entry: DeductionLine) => Math.round(entry.counted * 100) * TAX_PERCENT;
  const possible = round(lines.reduce((total, entry) => total + numerator(entry), 0) / 10_000);
  const extra = possible - lines.reduce((total, entry) => total + entry.refund, 0);
  const sorted = [...lines].sort((a, b) => numerator(b) % 10_000 - numerator(a) % 10_000);
  for (const entry of sorted.slice(0, extra)) entry.refund += 1;
  const refund = input.taxPaid === null ? possible : Math.min(possible, Math.max(input.taxPaid, 0));
  return {
    year: input.year,
    lines,
    possible,
    taxPaid: input.taxPaid,
    refund: round(refund),
    cappedByTax: input.taxPaid !== null && possible > input.taxPaid
  };
}

/** Зарплата «на руки» → удержанный НДФЛ: на руки — это 87 %. */
export function taxFromNetSalary(net: number): number {
  return round((net / (1 - TAX_RATE)) * TAX_RATE);
}

/** Заголовок файла для декларации по умолчанию — русский, как и сама декларация. */
export const DEDUCTION_CSV_HEADER = [
  "Дата",
  "Вид вычета",
  "Категория",
  "Описание",
  "Сумма"
] as const;

/**
 * Для декларации: операции года одним файлом, с ; и BOM — Excel откроет по-русски.
 *
 * Поля собирает Papa: категория «Аптека; оптика» раньше делила строку на лишнюю
 * колонку, а теперь берётся в кавычки. Название категории и описание набирает
 * человек (или приносит импорт из чужой выписки), поэтому они проходят через
 * escapeCsvField — иначе «=HYPERLINK(...)» Excel выполнил бы как формулу.
 * Заголовок передаёт экран на языке интерфейса.
 */
export function deductionCsv(
  spends: readonly DeductionSpend[],
  year: number,
  labels: Record<DeductionKind, string>,
  header: readonly string[] = DEDUCTION_CSV_HEADER
): string {
  const rows = spends
    .filter((spend) => spend.date.startsWith(String(year)))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((spend) => [
      spend.date.slice(0, 10),
      escapeCsvField(labels[spend.kind]),
      escapeCsvField(spend.category),
      // Одна операция — одна строка таблицы: перевод строки внутри описания
      // Excel показал бы, но строку высотой в абзац в декларацию не перепишешь.
      escapeCsvField((spend.description ?? "").replace(/[\n\r]+/g, " ")),
      spend.amount.toFixed(2).replace(".", ",")
    ]);
  const csv = Papa.unparse({ fields: [...header], data: rows }, { delimiter: ";", newline: "\n" });
  return `\uFEFF${csv}\n`;
}
