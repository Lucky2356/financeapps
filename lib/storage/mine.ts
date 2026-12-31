import { privateKeys, readExtra, writeExtra, clearExtras } from "./private-extras";
import { PERSON_MARK } from "@/lib/storage/NamespacedStorageAdapter";

/**
 * Мелочи, которые приложение держит в localStorage, — по одному человеку.
 *
 * localStorage один на всё устройство, и приставки у него нет. Пока человек был
 * один, это ничего не значило; с появлением второго часть того, что там лежит,
 * оказалась чужими данными в общем месте:
 *
 *   tx-saved-filters   сохранённые фильтры — НАЗВАНИЯ КАТЕГОРИЙ И СУММЫ;
 *   auto-backup-config куда и как часто класть копии;
 *   sync-folder        папка, в которую человек кладёт свои данные;
 *   quick-add-*        каким счётом он пользовался последним;
 *   notif-fired        о чём ему уже говорили.
 *
 * Разделяются именно эти. Настройки ВИДА — плотность, свёрнутая колонка,
 * открытая аналитика, язык — остаются общими нарочно: они про окно, а не про
 * человека, и делить их значило бы заставлять каждого настраивать вид заново.
 *
 * Приставка здесь та же, что у хранилища, и это не совпадение: одно устройство,
 * один способ сказать «это моё», и незачем заводить второй, который однажды
 * разойдётся с первым.
 */

/**
 * Кто сейчас за устройством. Пустая строка — первый человек, и это законное
 * значение: его мелочи лежат там же, где лежали, переносить нечего.
 */
let who = "";

/**
 * Запомнить, чьи мелочи читаем.
 *
 * Зовётся один раз, когда выбор человека состоялся. До этого момента приставка
 * пуста — и это безопасно ровно потому, что экраны рисуются ПОСЛЕ ворот, а
 * ворота выбора дожидаются. Случись наоборот, второй человек увидел бы чужие
 * фильтры; поэтому порядок и закреплён в воротах, а не оставлен на удачу.
 */
export function rememberWho(id: string): void {
  who = id;
}

/** Имя ключа этого человека. */
/** Кто сейчас за устройством: пусто — первый человек. */
export function currentWho(): string {
  return who;
}

export function mineKey(key: string): string {
  return who ? `${PERSON_MARK}${who}/${key}` : key;
}

/**
 * Читать и писать так же молча, как это делалось раньше.
 *
 * localStorage отказывает в приватном окне и при запрете на запись, и мелочи
 * вроде «какой счёт был последним» не стоят того, чтобы из-за них падал экран.
 * Обёртки здесь затем, чтобы каждое из семи мест не повторяло try/catch и не
 * забывало приставку.
 */
export function readMine(key: string): string | null {
  if (privateKeys.has(key)) return readExtra(who, key);
  try {
    return localStorage.getItem(mineKey(key));
  } catch {
    return null;
  }
}

export function writeMine(key: string, value: string): void {
  if (privateKeys.has(key)) return writeExtra(who, key, value);
  try {
    localStorage.setItem(mineKey(key), value);
  } catch {
    /* хранилище недоступно — мелочь того не стоит */
  }
}

export function removeMine(key: string): void {
  if (privateKeys.has(key)) return writeExtra(who, key, null);
  try {
    localStorage.removeItem(mineKey(key));
  } catch {
    /* хранилище недоступно — мелочь того не стоит */
  }
}

/**
 * Стирания мелочей здесь нарочно НЕТ.
 *
 * Написать его «на будущее» значило бы повторить западню пустой приставки, и
 * на этот раз она не ловится тем же приёмом, что в хранилище: там «моё» — это
 * «без чужой метки», а здесь рядом лежат ОБЩИЕ настройки вида, тоже без метки.
 * Перебор по такому правилу у первого человека снёс бы язык, плотность и
 * свёрнутые колонки всего устройства.
 *
 * Появится «удалить человека» — появится и стирание, но по явному списку
 * личных ключей, а не по форме имени.
 */

/**
 * Имена личных мелочей, в которых лежат ДАННЫЕ, а не настройки.
 *
 * Объявлены здесь, а не там, где ими пользуются, по той же причине, что и
 * суффиксы копий в хранилище: «Очистить все данные» и место, которое их пишет,
 * обязаны сходиться в одном имени намертво. Иначе однажды одно из них
 * переименуют, и очистка молча перестанет доставать до фильтров с названиями
 * категорий и суммами.
 */
export const SAVED_FILTERS_KEY = "tx-saved-filters";
export const LAST_ACCOUNT_KEY = "quick-add-last-account";
/**
 * Счёт, который быстрый ввод подставляет всегда, — настройка, а не данные.
 * Пусто — подставлять последний использованный, как прежде.
 */
export const DEFAULT_ACCOUNT_KEY = "quick-add-default-account";
export const NOTIFY_KEY = "notif-fired";
/** Устройства, которые это устройство уже видело в «Моих устройствах». */
export const KNOWN_DEVICES_KEY = "sync-known-devices";

/**
 * Стереть личные мелочи с данными — для «Очистить все данные».
 *
 * По явному списку, как и обещано выше, а не по форме имени. Куда класть
 * копии и какая папка для обмена — не трогаются: это «куда», а не «что», и
 * человек, очистивший данные, ведёт их дальше в тех же местах.
 */
export async function forgetMyData(): Promise<void> {
  const { vaultStorage } = await import("@/lib/vault/runtime");
  const { syncBankNotifications } = await import("@/lib/platform/android-bank");
  const owner = currentWho();
  removeMine("bank-notifications");
  for (const key of [...privateKeys, LAST_ACCOUNT_KEY, NOTIFY_KEY, "transfer-pairs-dismissed"]) {
    localStorage.removeItem(mineKey(key));
  }
  await clearExtras(vaultStorage);
  await syncBankNotifications(owner, false, true);
}
