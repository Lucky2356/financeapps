export function checkText(locale: string) {
  const en = locale === "en";
  return {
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
