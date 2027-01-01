// Хранилище, которое само отдаёт и забирает.
//
// Наружу — тот же StorageAdapter из пяти методов. Запись остаётся такой, какой
// была: мгновенной и местной. Отправка на сервер идёт следом, фоном, с
// повторами; приём — по подписке. Ни один из полутора сотен экранов об этом не
// узнаёт, и LocalApiClient не меняется ни на строку — ради этого шва всё и
// затевается.
//
// ГДЕ ЭТОТ СЛОЙ СТОИТ, и почему именно там:
//
//     LocalApiClient
//       └─ EncryptingStorageAdapter   ← здесь книга шифруется
//            └─ SyncingStorageAdapter ← здесь она уезжает на сервер
//                 └─ DesktopStorageAdapter
//
// Синхронизация НИЖЕ шифрования, а не выше. Значит, до неё доезжает уже
// запечатанное, и отправить открытую книгу она физически не может — не потому
// что мы аккуратны, а потому что открытой книги в этом слое просто нет. Встань
// он выше, сохранность держалась бы на внимательности того, кто однажды добавит
// сюда ещё одну ветку кода.
//
// Из того же места растёт второе правило: УЕЗЖАЕТ ТОЛЬКО ЗАПЕЧАТАННОЕ. Всё, что
// не похоже на шкатулку, остаётся на устройстве молча и навсегда. Так пометка
// «не спрашивать на этом устройстве» — а в ней лежит сам ключ книги — не
// уезжает никуда и никогда, и это следствие устройства, а не отдельной оговорки,
// которую можно забыть.
//
// Чего тут нарочно НЕТ: решения, что делать при расхождении. Слить две книги
// можно только открыв их, а ключа в этом слое нет. Поэтому слияние передаётся
// снаружи (см. lib/vault/runtime.ts) — тем, у кого ключ есть.

import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import type { StorageAdapter } from "@/lib/storage/StorageAdapter";
import {
  isOffline,
  type KnownVersion,
  type SlotName,
  type SlotSnapshot,
  type SyncTransport
} from "@/lib/sync/protocol";
import type { SealedBook } from "@/lib/sync/vault-crypto";
import { apiText } from "@/lib/i18n/api-text";

/** Где лежат номера версий ячеек. Содержимого книги здесь нет — только числа. */
export const SYNC_STATE_KEY = "financeSync";

/** Чем оканчивается ключ основы — версии, которую устройство видело последней. */
export const BASE_SUFFIX = ":base";

type Bookkeeping = {
  v: 1;
  versions: Record<SlotName, number>;
  /**
   * Когда сервер записал ту версию, что в `versions`. Необязательное: записи,
   * сделанные до него, читаются как раньше, без этой проверки.
   */
  stamps?: Record<SlotName, string>;
  /**
   * Ячейки с правками, которые ещё не уехали. Очередь на отправку живёт в
   * памяти, и без этого списка правка, сделанная без связи, после
   * перезапуска приложения не уезжала вовсе: запуск забирал серверное, видел
   * «та же версия» и считал, что всё сошлось. Значок говорил «всё на
   * сервере», а другие устройства правку не видели, пока человек не напишет
   * здесь что-нибудь ещё.
   */
  dirty?: SlotName[];
};

/**
 * Итог слияния.
 *
 * `differs` — не украшение, а то, без чего два устройства уходят в вечный
 * пинг-понг: слил, отправил, второе приняло, слило, отправило обратно, и так
 * до бесконечности на ровном месте. Отвечать на этот вопрос может только тот,
 * кто видит содержимое: шифротексты одной и той же книги всегда разные — у них
 * разный вектор инициализации, — и сравнивать их между собой бессмысленно.
 */
export type Merged = {
  /** Что должно лежать на устройстве после слияния. */
  body: SealedBook;
  /** Отличается ли слитое от серверного. Нет — отправлять нечего. */
  differs: boolean;
};

export type Merge = (
  slot: SlotName,
  /** Что лежит на устройстве. */
  mine: SealedBook | null,
  /** Что лежит на сервере. */
  theirs: SealedBook,
  /**
   * Версия, которую это устройство видело на сервере последней, — общий предок.
   * null, если его нет: первая встреча или книгу на устройстве чистили.
   */
  base: SealedBook | null
) => Promise<Merged>;

export type SyncStatus =
  /** Синхронизация не запущена: не вошли или сервера нет. */
  | "off"
  /** Всё отправлено и принято. */
  | "synced"
  /** Есть что отправить, идёт отправка. */
  | "sending"
  /** Связи нет; отправка ждёт в очереди и не потеряна. */
  | "offline"
  /** Сервер ответил ошибкой, которая не про связь. */
  | "error";

type Timer = (run: () => void, delayMs: number) => void;

/** Задержки перед повторами. Дальше — последняя, без бесконечного роста. */
const BACKOFF_MS = [2000, 4000, 8000, 16000, 30000];

/**
 * Сколько раз подряд можно упереться в отказ «вас обогнали», прежде чем
 * признать, что дело не в гонке. Три — это уже не совпадение, а вечный круг;
 * лучше остановиться и показать ошибку, чем молотить по серверу.
 */
const MAX_RACES = 3;

/** Повтор после ошибки, которая не про связь. */
const ERROR_RETRY_MS = 60_000;
/**
 * Дальше повторы после ошибки реже — вдвое за раз, до получаса. Ошибка,
 * которая не проходит сама (на устройстве кончилось место, книга не
 * записывается), иначе гоняла бы с сервера всю книгу раз в минуту, сколько
 * бы приложение ни было открыто, — а на телефоне это и трафик, и батарея.
 */
const ERROR_RETRY_MAX_MS = 30 * 60_000;

function sealed(value: unknown): value is SealedBook {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<SealedBook>;
  return candidate.alg === "AES-GCM" && typeof candidate.ct === "string";
}

/**
 * Что остаётся на устройстве, даже будучи запечатанным.
 *
 *   financeSync — собственная запись о версиях ячеек. Окажись она однажды
 *     зашифрованной, стала бы похожа на книгу и принялась бы синхронизировать
 *     сама себя.
 *   financeConflicts — спорные строки. Спор разбирает тот, кто его увидел, и
 *     разъезжаться по устройствам ему незачем: решение уедет обычной правкой.
 *   financeServer — адрес службы и входной билет. Отправлять билет на сервер,
 *     от которого он получен, было бы забавно.
 */
export const LOCAL_ONLY_KEYS: readonly string[] = [
  SYNC_STATE_KEY,
  "financeConflicts",
  "financeServer"
];

/**
 * Копия книги, отложенная перед переводом на новую схему хранилища.
 *
 * Ключ объявлен ЗДЕСЬ, а не там, где копия делается, и это не мелочь. Тот, кто
 * заводит такой ключ, и тот, кто решает, что не уезжает на сервер, — разные
 * места в разных слоях, и разойтись им ничего не мешает. Общая постоянная
 * связывает их намертво: имя копии и правило «не отправлять» построены из
 * одного и того же.
 */
export const PRE_UPGRADE_SUFFIX = ":before-upgrade";

/**
 * Копия книги, отложенная, когда её не удалось прочитать.
 *
 * Уезжала на сервер до сих пор — и зря. Заводила себе там отдельную ячейку,
 * то есть хранила ВТОРУЮ книгу на каждое устройство, где что-то однажды
 * сломалось, и разносила её по остальным устройствам как ячейку, которой у них
 * нет. Копия эта — про поломку на конкретной машине, и место ей на этой машине.
 */
export const RESCUE_SUFFIX = ":rescue";

/**
 * Копия всех данных, отложенная перед «Очистить все данные», — чтобы нажатие
 * можно было отменить неделю. Местная по той же причине, что и две выше: это
 * страховка ЭТОГО устройства, а не вторая книга для всех.
 */
export const BEFORE_CLEAR_SUFFIX = ":before-clear";

/**
 * То, что человек сам попросил держать только здесь, — например, фото чеков
 * при включённом «Фото чеков — только на этом устройстве».
 */
export const DEVICE_ONLY_SUFFIX = ":device";

/**
 * Ежедневные копии всех данных на главном устройстве. Это страховка ИМЕННО
 * этой машины: на случай, если синхронизация однажды привезёт что-то не то,
 * вернуть можно отсюда, без службы и без других устройств.
 */
export const LOCAL_COPY_SUFFIX = ":local-copy";

/**
 * Корзина: удалённое за 30 дней (lib/trash). Местная — каждое устройство
 * откладывает то, что исчезло из ЕГО книги, кто бы это ни удалил; возврат
 * уезжает ко всем обычной правкой.
 */
export const TRASH_SUFFIX = ":trash";

function syncableKey(key: string): boolean {
  return (
    !LOCAL_ONLY_KEYS.includes(key) &&
    !key.endsWith(BASE_SUFFIX) &&
    // Временная запись, которую делает перевод книги в запечатанный вид. Живёт
    // секунды и заводить себе ячейку на сервере не должна.
    !key.endsWith(":sealing") &&
    // Обе копии книги — местные. Ячейка на сервере одна на книгу, и удваивать
    // её копиями, которые нужны только здесь, незачем.
    !key.endsWith(PRE_UPGRADE_SUFFIX) &&
    !key.endsWith(RESCUE_SUFFIX) &&
    !key.endsWith(BEFORE_CLEAR_SUFFIX) &&
    !key.endsWith(DEVICE_ONLY_SUFFIX) &&
    !key.endsWith(LOCAL_COPY_SUFFIX) &&
    !key.endsWith(TRASH_SUFFIX)
  );
}

/**
 * Где лежит основа для ячейки.
 *
 * Хранится ЗАПЕЧАТАННОЙ — ровно в том виде, в каком приехала с сервера. Этот
 * слой её не открывает и открыть не может: ключа книги у него нет. Цена —
 * вторая копия книги на диске; за то, чтобы при расхождении никого не выбросить
 * молча, это недорого.
 */
function baseKey(slot: SlotName): string {
  return `${slot}${BASE_SUFFIX}`;
}

function first(set: Set<SlotName>): SlotName | null {
  for (const value of set) return value;
  return null;
}

/** Первая ячейка очереди, кроме отложенных в этом заходе. */
function firstKey(map: Map<SlotName, number>, skip: Set<SlotName>): SlotName | null {
  for (const key of map.keys()) if (!skip.has(key)) return key;
  return null;
}

export class SyncingStorageAdapter implements StorageAdapter {
  private epoch = 0;
  private readonly oversized = new Set<SlotName>();
  private transport: SyncTransport | null = null;
  private merge: Merge | null = null;
  private unwatch: (() => void) | null = null;

  /**
   * Ячейки, которые надо отправить, и НОМЕР ЗАПИСИ, с которой каждая встала в
   * очередь.
   *
   * Номер здесь не для порядка, а чтобы отличить «отправил то, что стояло» от
   * «отправил, а пока отправлял, человек написал ещё раз». Набором имён это
   * неразличимо: имя одно и то же, и снятие его после удачной отправки выносит
   * из очереди не отправленное, а как раз новое.
   *
   * Чем это было на живой машине: человек подключил компьютер, поработал,
   * поставил приложение на телефон — и телефон приехал пустым. На компьютере
   * при этом всё на месте и значок говорит «Всё на сервере». Написанное во
   * время отправки не уезжало никогда и никак себя не выдавало.
   */
  private readonly outbox = new Map<SlotName, number>();
  /** Ячейки, которые надо забрать. */
  private readonly inbox = new Set<SlotName>();

  private versions: Record<SlotName, number> = {};
  /**
   * Время, которым сервер пометил известную нам версию.
   *
   * Номер версии сам по себе не отличает «та же самая пятая» от «другая
   * пятая». Другая пятая появляется после возврата службы из ночной копии:
   * сервер откатился на третью, соседнее устройство дважды записало — и снова
   * пятая, но уже не наша. По номеру устройство решило бы, что всё видело, не
   * забрало бы чужое и не отправило бы своё. Время записи у двух пятых разное.
   */
  private stamps: Record<SlotName, string> = {};
  /** Ячейки с неотправленными правками — переживают перезапуск (см. Bookkeeping). */
  private dirty = new Set<SlotName>();
  private loaded = false;
  /** Ошибок подряд — для паузы перед следующим повтором. */
  private errors = 0;
  /**
   * Надо ли спросить у сервера перечень ячеек.
   *
   * Без перечня свежее устройство знает только про те ячейки, которые уже
   * завело у себя, — то есть второй и третий профили не доехали бы до него
   * никогда, и человек увидел бы, что часть книг пропала при переезде.
   */
  private askForSlots = false;

  /** Прогонка, идущая прямо сейчас. Второй такой же не заводится. */
  private running: Promise<void> | null = null;
  private attempt = 0;
  private retryArmed = false;

  /**
   * Сколько раз приложение писало в это хранилище.
   *
   * Слияние идёт долго — оно открывает две книги, складывает их и запечатывает
   * обратно, — и всё это время человек продолжает работать. Запись, попавшая в
   * середину, обязана пережить слияние: она уже на диске, и человек видит её на
   * экране. Счётчик нужен, чтобы это заметить: содержимое не сравнить, у двух
   * шифрований одной книги разные байты.
   */
  private writes = 0;

  /**
   * Записи приложения, которые идут прямо сейчас: начаты, но ещё не легли на
   * диск.
   *
   * Одного счётчика `writes` для этого мало. Поздняя запись (см. `applied`)
   * сама идёт через долгое слияние, и пока оно идёт, на диске лежит ещё
   * старое. Приём или отправка, начавшие в этот промежуток, прочитали бы это
   * старое, слили бы с сервером, положили бы слитое и сдвинули номер версии — а
   * потом запись приложения легла бы поверх, без приехавшего, и следующая
   * отправка стёрла бы чужую правку и на сервере. Поэтому запись отмечается
   * дважды — в начале, ДО первого ожидания, и в конце, — а приём и отправка
   * дожидаются, пока идущих записей не останется (см. quiet).
   */
  private writing = 0;
  private readonly writingDone: Array<() => void> = [];

  /**
   * Слияния, применённые к книге, которых приложение ещё не перечитывало.
   *
   * Приложение работает так: прочитать книгу целиком, изменить, записать
   * целиком. Между чтением и записью проходит время, и если слияние успело
   * лечь в этот промежуток, запись приложения вернёт книгу к тому виду, в
   * котором оно её прочитало, — то есть сотрёт всё, что приехало с другого
   * устройства. Ни одна проверка отдельного слоя этого не видит: и слияние, и
   * запись каждое по себе верны.
   *
   * Поэтому запись, пришедшая после применённого слияния, не кладётся поверх, а
   * СЛИВАЕТСЯ с ним — тем же трёхсторонним слиянием, где основой служит книга,
   * какой она была до слияния. Правка приложения при этом остаётся правкой, а
   * приехавшее остаётся на месте. Если приложение уже успело перечитать книгу,
   * слияние просто ничего не меняет.
   */
  private readonly applied = new Map<SlotName, { body: SealedBook; base: SealedBook | null }>();

  /**
   * Последняя версия, которую прочитало или записало приложение.
   *
   * Именно она — основа для «поздней записи»: приложение изменяет то, что
   * прочитало, а не то, что лежало на диске когда-то давно. Брать основой
   * состояние до первого из череды слияний неверно — между ними приложение
   * успевает перечитать книгу, и тогда его правка растёт уже из прочитанного.
   */
  private readonly lastRead = new Map<SlotName, SealedBook>();

  private state: SyncStatus = "off";
  private readonly listeners = new Set<(status: SyncStatus) => void>();

  constructor(
    private readonly inner: StorageAdapter,
    private readonly timer: Timer = (run, delayMs) => {
      setTimeout(run, delayMs);
    }
  ) {}

  // ——— то, ради чего всё: обычное хранилище ————————————————————————————

  async getItem<T>(key: string): Promise<T | null> {
    // Читаем всегда местное. Ходить за книгой в сеть значило бы, что без сети
    // приложение не открывается, — а оно местное и обязано открываться.
    const value = await this.inner.getItem<T>(key);
    if (sealed(value) && syncableKey(key)) {
      // Прочитанное становится точкой отсчёта: всё, что приложение запишет
      // дальше, выросло отсюда. Слияния, случившиеся ДО этого чтения, приложение
      // уже увидело, и защищать их от его записи больше не нужно.
      this.lastRead.set(key, value);
      this.applied.delete(key);
    }
    return value;
  }

  async setItem<T>(key: string, value: T): Promise<void> {
    if (sealed(value) && syncableKey(key)) {
      // Отметка — синхронно, до первого ожидания. Иначе приём, начатый, пока
      // запись ещё сливается или пишется, не узнал бы о ней (см. `writing`).
      this.writes += 1;
      this.writing += 1;
      let mixed = false;
      try {
        // Persist intent BEFORE the book. A crash may replay a harmless old
        // snapshot, never strand a new one behind a stale "synced" marker.
        if (this.loaded && !this.dirty.has(key)) {
          this.dirty.add(key);
          try { await this.persist(); }
          catch (error) {
            this.dirty.delete(key);
            throw error;
          }
        }
        const pending = this.applied.get(key);
        if (pending && this.merge) {
          const merged = await this.merge(key, value, pending.body, pending.base);
          await this.inner.setItem(key, merged.body);
          // До перечитывания клиент держит в кэше отправленную им книгу.
          // Следующая быстрая запись вырастет из value, а на диске уже
          // merged.body. Защищаем все такие записи, а не только первую.
          this.applied.set(key, { body: merged.body, base: value });
          mixed = true;
        } else {
          await this.inner.setItem(key, value);
          this.applied.delete(key);
        }
        // После сохранения клиент работает с собственной новой версией.
        this.lastRead.set(key, value);
      } finally {
        // И вторая отметка — по окончании: приём, взявший отметку посреди
        // записи, иначе счёл бы, что ничего не изменилось.
        this.writes += 1;
        this.writing -= 1;
        if (this.writing === 0) for (const resolve of this.writingDone.splice(0)) resolve();
      }
      this.queue(key);
      // Записанное НЕ равно тому, что приложение просило записать: сюда
      // подмешались строки с другого устройства. Промолчи мы здесь, экран
      // показал бы свою правку без них, и узнать об этом ему было бы неоткуда.
      if (mixed) this.announce(key);
      void this.pump();
      return;
    }
    await this.inner.setItem(key, value);
  }

  /**
   * Убрать с устройства — и НЕ убирать с сервера.
   *
   * «Очистить хранилище» — про эту машину, а не про книгу всех устройств.
   * Отправь мы следом пустоту, человек, нажавший очистку на телефоне, стёр бы
   * книгу и на компьютере, и у всех, с кем ею делится.
   *
   * Заодно забывается номер версии: со следующей встречей с сервером
   * устройство пойдёт от нуля, получит законный отказ «вас обогнали» и заберёт
   * книгу обратно. То есть очистка на устройстве, где книга уже была
   * синхронизирована, — это не потеря, а перезалив.
   */
  async removeItem(key: string): Promise<void> {
    await this.inner.removeItem(key);
    this.applied.delete(key);
    this.lastRead.delete(key);
    // Основа без книги — мусор, который при следующем слиянии выдал бы себя за
    // общего предка книги, которой здесь уже нет.
    if (syncableKey(key)) await this.inner.removeItem(baseKey(key));
    this.oversized.delete(key);
    this.outbox.delete(key);
    const wasDirty = this.dirty.delete(key);
    this.inbox.delete(key);
    if (wasDirty || this.versions[key] !== undefined) {
      delete this.versions[key];
      delete this.stamps[key];
      await this.persist();
    }
  }

  async clear(): Promise<void> {
    await this.inner.clear();
    this.applied.clear();
    this.lastRead.clear();
    this.oversized.clear();
    this.outbox.clear();
    this.inbox.clear();
    this.dirty.clear();
    this.versions = {};
    this.stamps = {};
    await this.persist();
  }

  async keys(): Promise<string[]> {
    return this.inner.keys();
  }

  // ——— синхронизация ————————————————————————————————————————————————

  /**
   * Подключает провод и слияние. До этого вызова слой — просто хранилище.
   *
   * Зовут это не один раз. Приложение поднимает синхронизацию на каждом
   * отпирании книги, а ещё сразу после подключения к службе — то есть за один
   * сеанс сюда заходят по нескольку раз. Раньше каждый заход открывал НОВЫЙ
   * поток событий, а прежний оставался висеть: ссылку на него просто
   * перезаписывали, закрыть его было уже нечем.
   *
   * Стоило это дорого и незаметно. Каждое изменение прилетало столько раз,
   * сколько потоков накопилось, и столько же раз шли за книгой — в журнале
   * службы это видно пачкой одинаковых запросов на одну операцию. На телефоне
   * за это платит батарея: висящие соединения никуда не деваются.
   */
  async start(transport: SyncTransport, merge: Merge): Promise<void> {
    const epoch = ++this.epoch;
    this.oversized.clear();
    // Прежний поток закрывается ПЕРВЫМ делом, до всего остального.
    this.unwatch?.();
    this.unwatch = null;
    this.transport = transport;
    this.merge = merge;
    await this.load();
    if (this.epoch !== epoch) return;

    // Событие говорит «сходи посмотри», а не «вот данные»: соединение рвётся,
    // события теряются, и сходиться всё обязано и без них.
    this.unwatch = transport.watch(
      ({ slot, version }) => {
        if (!syncableKey(slot) || (this.versions[slot] ?? 0) >= version) return;
        this.inbox.add(slot);
        void this.pump();
      },
      // Поток открылся заново — значит, какое-то время его не было, и всё, что
      // другие устройства записали за это время, прошло мимо. Без этого
      // устройство после первого же обрыва (телефон уснул, сменилась сеть)
      // показывало «подключено» и не видело чужих правок, пока человек сам
      // что-нибудь не запишет.
      () => this.catchUp()
    );

    // Первым делом — забрать всё, что уже лежит на сервере по знакомым ячейкам,
    // и отправить всё, что успели написать без связи.
    for (const key of await this.inner.keys()) {
      // Известные ячейки попадут в очередь ниже без чтения всей книги и фото.
      if (syncableKey(key) && !Object.hasOwn(this.versions, key) &&
          sealed(await this.inner.getItem(key))) this.inbox.add(key);
    }
    for (const slot of Object.keys(this.versions)) {
      if (syncableKey(slot)) this.inbox.add(slot);
    }
    // Правки, не уехавшие до прошлого закрытия, — снова в очередь.
    for (const slot of this.dirty) {
      if (syncableKey(slot) && !this.outbox.has(slot)) this.outbox.set(slot, this.writes);
    }
    await this.persist();

    // Спросить сервер, что у него вообще есть, — но НЕ здесь, а в очереди.
    // Запуск не имеет права ждать сеть: сервер, который отвечает не сразу или
    // не отвечает вовсе, подвесил бы открытие приложения, а оно местное и
    // обязано открываться всегда.
    if (this.epoch !== epoch) return;
    this.askForSlots = true;
    void this.pump();
  }

  /** Отключает провод. Написанное остаётся на устройстве, как и было. */
  stop(): void {
    this.epoch++;
    this.askForSlots = false;
    this.unwatch?.();
    this.unwatch = null;
    this.transport = null;
    this.merge = null;
    this.set("off");
  }

  private blockedReason: string | null = null;

  get mergeProblem(): string | null {
    return this.blockedReason;
  }

  get status(): SyncStatus {
    return this.state;
  }

  /**
   * Дождаться конца сверки с сервером — но не дольше `limitMs`.
   *
   * Для того, что приложение пишет само при запуске (регулярные платежи,
   * автоплатёж по долгу): писать их по книге, не видевшей чужих правок, значит
   * записать аренду второй раз, если другое устройство уже записало её. Нет
   * связи — ждать нечего, пишем по своей книге, как и раньше.
   */
  settled(limitMs: number): Promise<void> {
    const done = (status: SyncStatus) =>
      status === "synced" || status === "offline" || status === "error";
    if (done(this.state)) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        off();
        resolve();
      };
      const timer = setTimeout(finish, limitMs);
      const off = this.onStatus((status) => {
        if (done(status)) finish();
      });
    });
  }

  onStatus(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Прогнать очередь один раз.
   *
   * Наружу — чтобы проверки гоняли настоящую очередь, а не ждали таймеров, и
   * чтобы приложение могло толкнуть её при возвращении в сеть.
   */
  async flush(): Promise<void> {
    await this.pump();
  }

  /**
   * Сверить с сервером всё: спросить перечень ячеек и забрать те, что ушли
   * вперёд. Одна короткая просьба, если ничего не менялось, — поэтому её не
   * жалко делать при каждом возвращении в приложение и раз в пару минут.
   *
   * Это то, что делает синхронизацию независимой от потока событий. Поток —
   * ускорение: он рвётся, засыпает вместе с телефоном, а посредник по дороге
   * может держать его «открытым», хотя по нему давно ничего не идёт.
   */
  catchUp(): Promise<void> {
    this.askForSlots = true;
    // Идущая прямо сейчас прогонка могла уже пройти место, где спрашивают
    // перечень: её завела, например, запись приложения мгновением раньше.
    // Вернуть её обещание значило бы ответить «сверено», не спросив сервер
    // ни о чём, — а именно сверка замечает, что сервер вернули из копии или
    // что другое устройство завело ячейку. Поэтому дожидаемся её и прогоняем
    // ещё раз; флаг к этому времени ещё стоит, если она его не застала.
    const running = this.running;
    return running ? running.then(() => this.pump()) : this.pump();
  }

  private set(status: SyncStatus): void {
    if (status === "synced" || status === "off") this.blockedReason = null;
    if (this.state === status) return;
    this.state = status;
    for (const listener of this.listeners) listener(status);
  }

  /** Запоминает применённое слияние — до тех пор, пока приложение не перепишет книгу. */
  private remember(slot: SlotName, body: SealedBook, before: SealedBook | null): void {
    const pending = this.applied.get(slot);
    // Основа — то, что приложение читало последним. До первого чтения её нет, и
    // тогда сгодится книга, лежавшая до слияния.
    this.applied.set(slot, {
      body,
      base: pending ? pending.base : (this.lastRead.get(slot) ?? before)
    });
    this.announce(slot);
  }

  /** Книга на диске изменилась не рукой приложения. */
  private announce(slot: SlotName): void {
    for (const listener of this.appliedListeners) listener(slot);
  }

  private readonly appliedListeners = new Set<(slot: SlotName) => void>();

  /**
   * Книга изменилась не по воле приложения — приехало чужое.
   *
   * Приложение держит прочитанное в памяти и само об этом не узнает; ему нужно
   * сказать, чтобы оно перечитало и перерисовало.
   */
  onApplied(listener: (slot: SlotName) => void): () => void {
    this.appliedListeners.add(listener);
    return () => this.appliedListeners.delete(listener);
  }

  private async base(slot: SlotName): Promise<SealedBook | null> {
    const stored = await this.inner.getItem<unknown>(baseKey(slot));
    return sealed(stored) ? stored : null;
  }

  /** Та ли это версия, что мы уже видели: тот же номер и то же время записи. */
  private same(slot: SlotName, version: number, updatedAt: string | null): boolean {
    if (this.versions[slot] !== version) return false;
    const stamp = this.stamps[slot];
    return stamp === undefined || updatedAt === null || stamp === updatedAt;
  }

  /**
   * Ушёл ли сервер НАЗАД от того, что мы видели.
   *
   * Номер версии на сервере растёт и назад не ходит — кроме одного случая:
   * хозяин службы вернул базу из ночной копии. Тогда сервер отдаёт версию 3,
   * а устройство помнит 5 и держит основой книгу пятой версии. Слей мы с ней —
   * строки, записанные после копии (они есть в основе и у нас, но нет на
   * сервере), сочлись бы УДАЛЁННЫМИ на сервере: слияние выбросило бы их и у
   * нас, отправлять было бы нечего, и всё написанное на обоих устройствах с
   * ночи пропало бы молча. Тот же номер с другим временем записи — то же
   * самое, только соседнее устройство успело дописать до нашего номера.
   */
  private rewound(slot: SlotName, version: number, updatedAt: string | null): boolean {
    const known = this.versions[slot];
    if (known === undefined) return false;
    return version < known || (version === known && !this.same(slot, version, updatedAt));
  }

  /**
   * Общий предок для слияния с тем, что лежит на сервере.
   *
   * После возврата сервера назад (см. rewound) общий предок неизвестен —
   * основы нет, как при первой встрече. Слияние без основы ничего не считает
   * удалённым без следа удаления: свои строки остаются, серверные добавляются,
   * а `differs` отправляет слитое обратно на сервер.
   */
  private async ancestor(slot: SlotName, snapshot: SlotSnapshot): Promise<SealedBook | null> {
    // Сервер сам сказал, что помнящейся версии у него не было: его вернули из
    // копии, и другие устройства успели уйти ДАЛЬШЕ нашего номера. По номеру
    // этого не видно (он больше помнящегося), а основа наша — из истории,
    // которой на сервере нет.
    if (snapshot.ancestor === "unknown") return null;
    if (this.rewound(slot, snapshot.version, snapshot.updatedAt)) return null;
    return this.base(slot);
  }

  /**
   * Помнящаяся версия ячейки — чтобы спросить сервер, видел ли он её. Без
   * времени записи (записи до его появления) спрашивать нечем.
   */
  private known(slot: SlotName): KnownVersion | undefined {
    const version = this.versions[slot];
    const updatedAt = this.stamps[slot];
    return version !== undefined && version > 0 && updatedAt !== undefined
      ? { version, updatedAt }
      : undefined;
  }

  /** Запомнить версию сервера, которую мы теперь знаем. */
  private seen(slot: SlotName, version: number, updatedAt: string | null): void {
    this.versions[slot] = version;
    if (updatedAt === null) delete this.stamps[slot];
    else this.stamps[slot] = updatedAt;
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    const stored = await this.inner.getItem<Bookkeeping>(SYNC_STATE_KEY);
    this.versions = stored?.v === 1 ? { ...stored.versions } : {};
    this.stamps = stored?.v === 1 && stored.stamps ? { ...stored.stamps } : {};
    // Записанное до запуска (в памяти) и записанное в прошлый раз — вместе.
    for (const slot of stored?.v === 1 ? (stored.dirty ?? []) : []) this.dirty.add(slot);
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    if (!this.loaded) return;
    await this.inner.setItem<Bookkeeping>(SYNC_STATE_KEY, {
      v: 1,
      versions: { ...this.versions },
      stamps: { ...this.stamps },
      dirty: [...this.dirty]
    });
  }

  /**
   * Прогонка идёт в одном экземпляре, и второй вызов ЖДЁТ первый, а не уходит
   * ни с чем. Разница не косметическая: уйди он ни с чем, вызвавший решил бы,
   * что очередь разобрана, хотя она только начата.
   */
  private pump(): Promise<void> {
    if (this.running) return this.running;
    if (!this.transport || !this.merge) return Promise.resolve();
    const epoch = this.epoch;
    this.running = this.drain(epoch).finally(() => {
      this.running = null;
      if (epoch !== this.epoch && this.transport && this.askForSlots) void this.pump();
      // Событие или запись, пришедшие в самом конце прогонки — после того как
      // очередь сочли пустой, но до того как прогонка закончилась, — иначе
      // ждали бы следующего повода, которого может и не быть.
      if (this.state === "synced" && (this.inbox.size > 0 || this.outbox.size > 0)) {
        void this.pump();
      }
    });
    return this.running;
  }

  private async drain(epoch: number): Promise<void> {
    try {
      if (this.askForSlots && this.transport) {
        const summaries = await this.transport.list();
        if (epoch !== this.epoch) return;
        for (const summary of summaries) {
          // Только то, что ушло вперёд: забирать заново уже виденное незачем, а
          // ячеек с фото чеков у человека могут быть сотни.
          if (!syncableKey(summary.slot)) continue;
          if (this.same(summary.slot, summary.version, summary.updatedAt)) continue;
          this.inbox.add(summary.slot);
        }
        // Спрошено. Не вышло — флаг остаётся, и следующий заход спросит снова.
        this.askForSlots = false;
      }

      // По одной ячейке за раз, и убираем её из очереди ТОЛЬКО после успеха.
      // Возьми мы всю очередь списком и очисти заранее — первый же обрыв связи
      // посреди списка унёс бы с собой всё, что стояло за ним, и отправлять
      // это было бы уже некому: в хранилище оно записано, а в очереди нет.
      //
      // Ячейка, которую не удалось принять (не открылась, слияние отказало),
      // откладывается до следующего захода, а очередь идёт дальше. Раньше
      // она стояла первой в очереди и падала снова и снова, и ни одна правка
      // этого устройства больше не уезжала — до переустановки.
      // Отложенная потому, что человек писал быстрее, чем мы сливали, тоже
      // уходит в конец, а не теряется: прежде «вернуть в очередь» внутри
      // receive было пустым звуком — ячейка тут же из очереди удалялась.
      const stuck = new Set<SlotName>();
      const later = new Set<SlotName>();
      for (;;) {
        if (epoch !== this.epoch) return;
        const incoming = first(this.inbox);
        if (incoming !== null) {
          this.inbox.delete(incoming);
          try {
            if (!(await this.receive(incoming, epoch))) later.add(incoming);
          } catch (error) {
            if (isOffline(error)) {
              this.inbox.add(incoming);
              throw error;
            }
            if (error instanceof MergeBlockedError) this.blockedReason = error.message;
            stuck.add(incoming);
          }
          continue;
        }
        const outgoing = firstKey(this.outbox, this.oversized.size ? new Set([...stuck,...this.oversized]) : stuck);
        if (outgoing === null) break;
        // Отметка снимается ДО отправки и сверяется ПОСЛЕ. Совпала — из
        // очереди уходит ровно то, что уехало. Не совпала — значит человек
        // написал, пока мы отправляли, и его запись остаётся в очереди.
        const queued = this.outbox.get(outgoing);
        try {
          await this.send(outgoing, epoch);
          if (epoch !== this.epoch) return;
        } catch (error) {
          if (epoch !== this.epoch) return;
          if (error instanceof Error && "status" in error && error.status === 413 && this.outbox.get(outgoing) === queued) {
            this.oversized.add(outgoing);
            this.blockedReason = error.message;
            continue;
          }
          if (isOffline(error)) throw error;
          // Не отправилась (слияние с серверным отказало) — остаётся в
          // очереди до следующего захода, а очередь идёт дальше. Прежде она
          // стояла первой и роняла прогонку целиком, и ни одна другая ячейка
          // этого устройства больше не уезжала.
          if (error instanceof MergeBlockedError) this.blockedReason = error.message;
          stuck.add(outgoing);
          continue;
        }
        if (this.outbox.get(outgoing) === queued) {
          this.outbox.delete(outgoing);
          this.dirty.delete(outgoing);
          await this.persist();
        }
      }
      for (const slot of [...stuck, ...later]) this.inbox.add(slot);
      if (stuck.size > 0) {
        this.set("error");
        this.armAfterError();
        return;
      }
      if (this.oversized.size) {
        this.set("error");
        return;
      }
      this.attempt = 0;
      this.errors = 0;
      this.set("synced");
      if (later.size > 0) this.arm();
    } catch (error) {
      if (epoch !== this.epoch) return;
      if (isOffline(error)) {
        this.set("offline");
        this.arm();
      } else {
        this.set("error");
        // Раньше после ошибки повтора не было вовсе: синхронизация вставала до
        // перезапуска приложения, а значок так и висел. Ошибка сервера чаще
        // всего проходит сама (служба перезапускалась, гонка устройств), и
        // пробовать снова надо — но не часто.
        this.armAfterError();
      }
    }
  }

  /** Поставить ячейку в очередь на отправку, пометив её текущей записью. */
  private queue(slot: SlotName): void {
    this.oversized.delete(slot);
    this.outbox.set(slot, this.writes);
    // На диск — только когда ячейка становится «грязной», а не на каждую
    // правку: пока человек печатает, отметка уже стоит.
    if (!this.dirty.has(slot)) {
      this.dirty.add(slot);
      void this.persist().catch(() => {});
    }
  }

  /**
   * Дождаться, пока идущие записи приложения лягут на диск.
   *
   * Приём и отправка читают книгу с диска; посреди записи там ещё старое, и
   * слитое из него было бы затёрто записью, как только та закончится. Ждать
   * недолго: запись — это одно слияние и одна запись на диск. Сама запись
   * очереди не ждёт никогда, так что друг друга они не запирают.
   */
  private async quiet(): Promise<void> {
    while (this.writing > 0) {
      await new Promise<void>((resolve) => this.writingDone.push(resolve));
    }
  }

  /** Писал ли человек с отметки `mark` — или пишет прямо сейчас. */
  private touched(mark: number): boolean {
    return this.writes !== mark || this.writing > 0;
  }

  /** Повтор после ошибки: минута, две, четыре… до получаса. */
  private armAfterError(): void {
    const delay = Math.min(ERROR_RETRY_MS * 2 ** this.errors, ERROR_RETRY_MAX_MS);
    if (!this.retryArmed) this.errors += 1;
    this.arm(delay);
  }

  /** Ставит повтор. Задержка растёт, но не бесконечно. */
  private arm(fixed?: number): void {
    if (this.retryArmed) return;
    this.retryArmed = true;
    const delay = fixed ?? BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)];
    this.attempt += 1;
    this.timer(() => {
      this.retryArmed = false;
      void this.pump();
    }, delay);
  }

  /** Принять ячейку. `false` — не успели (человек пишет), повторить позже. */
  private async receive(slot: SlotName, epoch: number): Promise<boolean> {
    const transport = this.transport;
    const merge = this.merge;
    if (!transport || !merge) return true;

    const known = this.known(slot);
    const snapshot = known ? await transport.pull(slot, known) : await transport.pull(slot);
    if (epoch !== this.epoch) return true;
    if (snapshot.body === null) {
      // На сервере пусто, а у нас что-то есть — значит, мы первые.
      if (sealed(await this.inner.getItem(slot))) this.queue(slot);
      return true;
    }
    if (this.same(slot, snapshot.version, snapshot.updatedAt)) return true;

    for (let attempt = 0; attempt < 3; attempt++) {
      await this.quiet();
      const mark = this.writes;
      const mine = await this.inner.getItem<unknown>(slot);
      const result = await merge(
        slot,
        sealed(mine) ? mine : null,
        snapshot.body,
        await this.ancestor(slot, snapshot)
      );

      // Пока мы сливали, человек что-то записал. Положи мы слитое как есть —
      // его запись исчезла бы с экрана, хотя он её только что сделал. Сливаем
      // заново, теперь уже вместе с ней.
      if (epoch !== this.epoch) return true;
      if (this.touched(mark)) continue;

      this.remember(slot, result.body, sealed(mine) ? mine : null);
      await this.inner.setItem(slot, result.body);
      // Основой становится то, что лежит на сервере, а НЕ то, что получилось
      // при слиянии: общий предок — это последняя общая точка, а слитое своё
      // второе устройство ещё не видело.
      await this.inner.setItem(baseKey(slot), snapshot.body);
      this.seen(slot, snapshot.version, snapshot.updatedAt);
      await this.persist();

      // Отправляем обратно, только если в слитом есть что-то наше. Иначе два
      // устройства перекидывали бы одну и ту же книгу друг другу без конца.
      if (result.differs) this.queue(slot);
      return true;
    }

    // Человек пишет быстрее, чем мы сливаем. Не страшно: ячейка остаётся в
    // очереди (см. drain), и следующий заход разберёт её вместе со всем
    // написанным.
    return false;
  }

  private async send(slot: SlotName, epoch: number): Promise<void> {
    const transport = this.transport;
    const merge = this.merge;
    if (!transport || !merge) return;

    for (let race = 0; race <= MAX_RACES; race++) {
      await this.quiet();
      // Отметка — ДО чтения книги, а не после ответа сервера. Запись, легшая,
      // пока запрос висел на сети, иначе прошла бы незамеченной, и слитое из
      // отправленной (уже устаревшей) книги затёрло бы её на диске.
      const mark = this.writes;
      const body = await this.inner.getItem<unknown>(slot);
      if (!sealed(body)) return;

      if (epoch !== this.epoch) return;
      this.set("sending");
      const known = this.known(slot);
      const result = await transport.push(slot, {
        baseVersion: this.versions[slot] ?? 0,
        // Время помнящейся версии — чтобы сервер не принял запись поверх
        // «другой пятой» после возврата из копии (см. PutRequest).
        ...(known ? { baseUpdatedAt: known.updatedAt } : {}),
        body
      });

      if (epoch !== this.epoch) return;
      if (result.ok) {
        // Сервер принял наше — теперь общая точка это оно.
        await this.inner.setItem(baseKey(slot), body);
        this.seen(slot, result.version, result.updatedAt);
        await this.persist();
        return;
      }

      // Нас обогнали. Это не ошибка, а обычный ход: сливаем с тем, что нам
      // вернули вместе с отказом, кладём слитое на устройство и пробуем снова
      // уже поверх их версии.
      if (result.current.body === null) {
        this.seen(slot, result.current.version, result.current.updatedAt);
        await this.persist();
        continue;
      }

      // Отказ тоже бывает «из прошлого»: сервер вернули из копии, а мы
      // предъявили номер, которого у него больше нет. Основа тогда та же, что и
      // при приёме, — никакая (см. ancestor).
      const merged = await merge(
        slot,
        body,
        result.current.body,
        await this.ancestor(slot, result.current)
      );
      if (epoch !== this.epoch) return;
      if (this.touched(mark)) {
        // Та же гонка, что и при приёме: записанное человеком, пока мы сливали,
        // затирать нельзя. Слитое выбрасываем и заходим на круг заново.
        //
        // И НЕ сдвигаем ни номер версии, ни основу. Прежде здесь они уходили
        // на серверные — хотя серверное в книгу на диске так и не попало. Тогда
        // следующая отправка шла поверх серверной версии, сервер её принимал, и
        // чужая правка пропадала: и на сервере, и — через трёхстороннее
        // слияние — на остальных устройствах. С прежним номером сервер снова
        // ответит «вас обогнали», и слияние пойдёт уже со свежей записью.
        continue;
      }
      this.remember(slot, merged.body, body);
      await this.inner.setItem(slot, merged.body);
      await this.inner.setItem(baseKey(slot), result.current.body);
      this.seen(slot, result.current.version, result.current.updatedAt);
      await this.persist();
      if (!merged.differs) return;
    }

    // Три подряд — это уже не гонка, а круг. Лучше сказать вслух — и НЕ
    // выпускать ячейку из очереди. Раньше здесь только менялся значок, а
    // прогонка шла дальше и снимала ячейку с отправки как отправленную: на
    // устройстве запись есть, на сервере нет, и никто больше за ней не придёт.
    throw new Error(apiText("api.sync.contention"));
  }
}
