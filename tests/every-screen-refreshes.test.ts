import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Сторож: экран, читающий книгу, обязан её и перечитывать.
//
// Книга меняется не только рукой человека. Её приносит синхронизация с другого
// устройства — и кладёт прямо в хранилище, ниже приложения. Место, прочитавшее
// свои числа один раз при открытии, остаётся с ними навсегда: человек видит на
// одном экране одни суммы, на другом — другие, и обе прочитаны из одной книги.
//
// Найдено на живой паре устройств: синхронизация уже поднимала экраны, читавшие
// через useApiPageData, а разделы со своим запросом — аналитика, отчёты,
// прогноз, правила, колокольчик — оставались вчерашними. Проверок на это не
// было ни одной: каждый такой раздел писался отдельно и подписаться забывал
// тоже отдельно.
//
// Поэтому сторож смотрит на ИСХОДНИК, а не на поведение. Поведение каждого из
// двадцати разделов пришлось бы проверять двадцатью проверками, и двадцать
// первый так же тихо остался бы без своей.

const ROOTS = ["components", "app", "hooks"];

/**
 * Как место со своим запросом узнаёт, что книга изменилась.
 *
 * useApiPageData сюда не входит, хотя и перечитывает себя сам: он отвечает за
 * свой запрос, а не за соседний. Файл, где рядом с ним стоял ещё и свой
 * `apiClient.get`, проходил сторожа «за компанию» — так «Сравнить с учётом» в
 * таблице и список счетов в настройках оставались со старыми числами.
 */
const SUBSCRIPTIONS = ["onDataChanged", "useDataVersion"];

export function subscribed(source: string): boolean {
  return SUBSCRIPTIONS.some((mark) => source.includes(mark));
}

/**
 * Места, которые читают по требованию, а не показывают книгу.
 *
 * Каждое — с причиной. Читают они в ответ на действие человека (нажал кнопку,
 * открыл окно, начал искать), и к моменту чтения книга уже свежая. Подписка тут
 * не нужна и была бы вредна: лишние запросы к бирже и к языковой модели стоят
 * денег и времени.
 *
 * Список закрытый. Добавить сюда новое место можно, но придётся написать здесь
 * же, почему оно читает по требованию, — а это ровно тот вопрос, который стоит
 * задать себе, заводя такое место.
 */
const ON_DEMAND: Record<string, string> = {
  "components/settings/settings-form/general-section.tsx": "курс читается при выборе валюты, а при подтверждении проверяется повторно",
  "components/ai/ai-budget-plan-card.tsx": "спрашивает модель по нажатию кнопки",
  "components/ai/ai-goal-plan-button.tsx": "спрашивает модель по нажатию кнопки",
  "components/ai/ai-quick-add.tsx": "разбирает строку, введённую человеком",
  "components/ai/ai-review-card.tsx": "спрашивает модель по нажатию кнопки",
  "components/analytics/ai-insight-panel.tsx": "спрашивает модель по нажатию кнопки",
  "components/automation-runner.tsx": "фоновый прогон при загрузке, не экран",
  "components/command-palette.tsx": "читает при открытии палитры",
  "components/dashboard/distribute-cashflow.tsx": "читает при открытии окна (зависимость open)",
  "components/drilldown/amount-drilldown.tsx": "читает при раскрытии суммы",
  "components/investments/inline-stock-chart.tsx": "котировки с биржи, а не книга",
  "components/transactions/transaction-manager/helpers.ts":
    "считает части разделённой покупки по нажатию «Удалить»",
  "components/sync/replace-local.tsx": "снимает копию по нажатию «Сохранить копию и заменить»",
  "components/investments/security-search.tsx": "поиск бумаги по набранному",
  "components/transactions/favorite-chips.tsx":
    "внутри окна быстрой записи: читает при каждом его открытии",
  "components/sheet/sheet-wizard.tsx": "мастер таблицы: читает факт, когда окно открыли",
  "components/transactions/receipt-photo-dialog.tsx": "окно фото чека: читает при открытии",
  "components/debts/pay-debt-dialog.tsx": "окно платежа по долгу: читает счета при открытии",
  "components/accounts/reconcile-dialog.tsx": "окно сверки: читает операции счёта при открытии",
  "components/investments/portfolio-value-chart.tsx":
    "котировки с биржи, а не книга; портфель приходит от подписанного экрана",
  "components/investments/rebalance-panel.tsx":
    "форма целевых долей: перечитывание на каждую запись стирало бы набранное",
  "components/transactions/transaction-manager/use-bulk-actions.ts":
    "спрашивает связанные строки по нажатию «Удалить» и сверяет их при подтверждении",
  "components/transactions/transaction-manager/use-row-actions.ts":
    "читает фото удаляемой операции по нажатию «Удалить», чтобы «Отменить» вернуло и его",
  "components/goals/goal-manager.tsx":
    "окна цели (правка, пополнение, удаление): читают счета, когда окно открыли",
  "components/debts/debt-manager.tsx": "окно долга: читает счета и категории при открытии",
  "components/quick-add-fab/use-quick-add-open.ts": "окно быстрой записи: читает при открытии",
  "components/quick-add-fab/use-quick-add-hints.ts":
    "окно быстрой записи: лимиты — пока оно открыто (зависимость open)",
  "components/import/import-export-panel.tsx":
    "копия — по нажатию «Скачать»; отложенная перед обновлением книга меняется только с обновлением"
};

/**
 * Читает ли исходник книгу.
 *
 * Не подстрокой «apiClient.get»: вызов, разбитый Prettier на две строки
 * («apiClient» и «.get(…)» под ним), подстроку не содержит, и сторож его не
 * видел. Так дюжина мест читала книгу мимо сторожа — нашлось, когда удаление
 * `get<T>` склеило один такой вызов обратно в строку.
 */
export function readsBook(source: string): boolean {
  return /apiClient\s*\.get\b/.test(source);
}

/**
 * Путь — всегда с прямым слэшем, на любой системе.
 *
 * join даёт «components\\ai\\карточка.tsx» на Windows и
 * «components/ai/карточка.tsx» на остальных. Список исключений выше написан
 * прямыми слэшами, и без приведения сторож краснел ровно на одной системе из
 * двух: локально всё сходилось, а сборка под Windows падала на всех одиннадцати
 * строках списка разом. Обидно вдвойне: сторож написан ради того, чтобы всё
 * работало одинаково везде, — и сам работал по-разному.
 *
 * Заменяется именно обратный слэш, а не системный разделитель. Через разделитель
 * было бы «правильнее», но на Linux он и так прямой — то есть приведение стало
 * бы пустым действием, и проверить его здесь было бы нельзя. А проверять
 * починку на той самой системе, где поломки не видно, мы сегодня уже пробовали.
 */
export function toPosix(path: string): string {
  return path.replace(/\\/g, "/");
}

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = toPosix(join(dir, entry));
    if (statSync(full).isDirectory()) {
      found.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      found.push(full);
    }
  }
  return found;
}

describe("каждый экран перечитывает себя", () => {
  it("путь приводится к прямому слэшу на любой системе", () => {
    // Эта проверка и есть починка той поломки, что уронила сборку 1.39.0.
    // Она краснеет на Linux, если приведение убрать, — то есть видна там, где
    // её пишут, а не только на Windows через двадцать минут сборки.
    expect(toPosix("components\\ai\\ai-quick-add.tsx")).toBe("components/ai/ai-quick-add.tsx");
    expect(toPosix("components/ai/ai-quick-add.tsx")).toBe("components/ai/ai-quick-add.tsx");
  });

  it("вызов, разбитый на строки, — тоже чтение", () => {
    // Сама проверка проверяема: верни поиск подстроки — и краснеет эта строка.
    expect(readsBook('await apiClient.get("/accounts")')).toBe(true);
    expect(readsBook('apiClient\n      .get("/accounts")\n      .then(show)')).toBe(true);
    expect(readsBook('apiClient.post("/accounts", body)')).toBe(false);
    expect(readsBook("apiClient.getter")).toBe(false);
  });

  it("свой запрос рядом с useApiPageData не подписан «за компанию»", () => {
    const page = 'const { data } = useApiPageData(initial, "/sheet");';
    const own = 'apiClient.get("/sheet/facts").then(setFacts)';
    expect(subscribed(`${page}\n${own}`)).toBe(false);
    expect(subscribed(`${page}\nconst version = useDataVersion();\n${own}`)).toBe(true);
  });

  it("читающий книгу либо подписан, либо назван читающим по требованию", () => {
    const unsubscribed: string[] = [];

    for (const root of ROOTS) {
      for (const file of walk(root)) {
        const source = readFileSync(file, "utf8");
        if (!readsBook(source)) continue;
        if (subscribed(source)) continue;
        unsubscribed.push(file);
      }
    }

    const unexplained = unsubscribed.filter((file) => !(file in ON_DEMAND));

    expect(unexplained, "читают книгу и не узнают о её изменении").toEqual([]);
  });

  it("список читающих по требованию не протух", () => {
    // Список, переживший удаление файла или его подписку, тихо разрешает то,
    // чего давно нет, — и однажды разрешит совсем другое место с тем же именем.
    const stale = Object.keys(ON_DEMAND).filter((file) => {
      let source: string;
      try {
        source = readFileSync(file, "utf8");
      } catch {
        return true; // файла больше нет
      }
      if (!readsBook(source)) return true; // больше не читает
      return subscribed(source); // уже подписан
    });

    expect(stale, "лишние строки в списке читающих по требованию").toEqual([]);
  });
});
