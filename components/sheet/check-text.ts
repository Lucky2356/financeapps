export function checkText(locale: string) {
  const en = locale === "en";
  return {
    changed: (version: string) => en ? `Calculation differences (v${version} → now)` : `Расхождения в расчётах (v${version} → сейчас)`,
    decimalReview: en
      ? "Intermediate amounts now use decimal arithmetic. Compare the totals below. The entries themselves have not changed."
      : "Промежуточные суммы теперь считаются в десятичной системе. Сверьте итоги ниже. Сами записи не менялись.",
    review: en
      ? "Compare the same entries under both sets of rules. Codes like 1E3-20 are text. Start a formula with = to include it in totals. No entries were changed."
      : "Сравниваем одни и те же записи по старым и новым правилам. Коды вроде 1E3-20 считаются текстом. Чтобы учесть выражение в сумме, поставьте перед ним =. Сами записи не менялись.",
    textCell: en ? "text" : "текст",
    errorCell: en ? "error" : "ошибка",
    unsafeImport: en
      ? "Import stopped to avoid losing digits. In a copy of the workbook, store identifiers as text or reduce the amount’s precision."
      : "Импорт остановлен, чтобы не потерять цифры. В копии файла сохраните код как текст или округлите сумму до нужной точности.",
    ambiguous: en
      ? "The original cell type is unknown. This entry is treated as text and excluded from totals until you choose."
      : "Исходный тип ячейки неизвестен. Пока вы не выберете тип, запись считается текстом и не входит в сумму.",
    asText: en ? "Keep as text" : "Оставить текстом",
    asNumber: en ? "Use as number" : "Считать числом",
    unsafe: en
      ? "This entry cannot be converted to a number without losing precision."
      : "Эту запись нельзя преобразовать в число без потери точности.",
    redo: en ? "Redo" : "Повторить",
    check: en ? "Check workbook" : "Проверить книгу",
    checking: en ? "Checking formulas…" : "Проверяем формулы…",
    checked: en ? "Checked sheets" : "Проверено листов",
    issues: en ? "Errors" : "Ошибок",
    cycle: en ? "Circular reference" : "Циклическая ссылка",
    precision: en ? "Show more digits" : "Больше знаков",
    freeze: en ? "Freeze headings and first column" : "Закрепить заголовки и первый столбец",
    references: en ? "References" : "Ссылки",
    dependents: en ? "Used by" : "Зависят от ячейки",
    cached: en ? "Compared with Excel" : "Сверено с Excel",
    missing: en ? "No saved result" : "Нет сохранённого результата",
    differences: en ? "Different results (Excel → app)" : "Расхождения (Excel → приложение)",
    ignoreHidden: en ? "Only visible sheets are imported." : "Переносятся только видимые листы.",
    open: en ? "Open sheet" : "Открыть лист",
    more: en ? "Show more" : "Показать ещё"
  };
}
