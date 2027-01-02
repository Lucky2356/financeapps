import { expect, it } from "vitest";
import { CsvImportMapper } from "@/services/import/CsvImportMapper";
import { parseImportedAmount } from "@/services/import/CsvParsing";

it.each([
  "100 abc", "XYZ 100", "100 USD EUR", "USD 100 ₽", "100 ₽₽", "100 UNK", "--100",
  "-+100", "−—100", "++100", "100--", "-100-", "(+100)", "-(100)", "((100))",
  "100 DR CR", "+100 DR", "100 CR-", "DR 100", "100 DR DR", "1.2E+3.45",
  "100.00.", "1+0", "1,50млнруб", "1.5 тысруб", "1.2E+", "1e-"
])("rejects malformed or contradictory CSV amounts %s", value => {
  expect(parseImportedAmount(value)).toBeNull();
});

it.each([
  ["-100 ₽", -100], ["+100", 100], ["AMD 100", 100], ["100 EUR DR", -100],
  ["USD -1.2e+3", -1200], ["-USD 1.2e-2", -0.012], ["руб.100", 100],
  ["100.25 ₽-", -100.25], ["(1 250,00 руб.)", -1250], ["(100) USD", -100],
  ["100cr", 100], ["100dr", -100], ["1 234,56 тенге", 1234.56], ["1.23E+3 GBP", 1230],
  ["100 IDR", 100]
] as const)("preserves valid CSV amounts %s", (source, expected) => {
  expect(parseImportedAmount(source)).toBe(expected);
});

it("reports malformed amounts before writing without echoing statement fields", () => {
  const mapper = new CsvImportMapper();
  const rows = ["100 abc", "-+100", "100 USD", "100DR"].map(amount => ({ amount, date: "02.01.2027" }));
  const mapping = mapper.suggestColumns(["amount", "date"]);
  for (const locale of ["ru", "en"] as const) {
    const result = mapper.validateRows(rows, mapping, locale);
    expect(result.validRows).toBe(2);
    expect(result.invalidRows).toBe(2);
    expect(result.warnings[0]).toMatch(locale === "ru" ? /валют/i : /currency/i);
    expect(result.warnings[1]).toMatch(locale === "ru" ? /знак/i : /sign/i);
    expect(result.warnings.join(" ")).not.toContain("abc");
  }
});
