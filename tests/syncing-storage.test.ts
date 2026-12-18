import { beforeEach, describe, expect, it, vi } from "vitest";

import { MergeBlockedError } from "@/lib/sync/merge-blocked";
import { MemoryStorageAdapter } from "@/lib/storage/MemoryStorageAdapter";
import {
  BASE_SUFFIX,
  PRE_UPGRADE_SUFFIX,
  RESCUE_SUFFIX,
  SYNC_STATE_KEY,
  SyncingStorageAdapter,
  type Merge
} from "@/lib/storage/SyncingStorageAdapter";
import type { SyncTransport } from "@/lib/sync/protocol";
import type { SealedBook } from "@/lib/sync/vault-crypto";
import { FakeSyncServer } from "./helpers/fake-sync-server";

const SLOT = "localFinanceState_default";

/**
 * Шкатулка понарошку: этому слою всё равно, что внутри, — он видит только
 * форму. Настоящее шифрование проверяется в encrypting-storage.test.ts.
 */
function box(ct: string): SealedBook {
  return { v: 1, alg: "AES-GCM", iv: "iv", ct };
}

/** Слияние-склейка: складывает две метки в одну через плюс, по алфавиту. */
const glue: Merge = async (_slot, mine, theirs) => {
  const ours = mine ? mine.ct.split("+") : [];
  const bits = [...new Set([...ours, ...theirs.ct.split("+")])].sort();
  return { body: box(bits.join("+")), differs: bits.length > theirs.ct.split("+").length };
};

describe("синхронизирующее хранилище", () => {
  let device: MemoryStorageAdapter;
  let server: FakeSyncServer;
  let storage: SyncingStorageAdapter;
  let timers: Array<{ run: () => void; delayMs: number }>;

  beforeEach(() => {
    device = new MemoryStorageAdapter();
    server = new FakeSyncServer();
    timers = [];
    storage = new SyncingStorageAdapter(device, (run, delayMs) => {
      timers.push({ run, delayMs });
    });
  });

  describe("повторный запуск", () => {
    it("не копит подписки: прежняя закрывается", async () => {
      // Приложение поднимает синхронизацию на каждом отпирании книги и ещё раз
      // сразу после подключения к службе. Раньше каждый заход открывал новый
      // поток, а прежний оставался висеть: ссылку перезаписывали, закрыть его
      // было уже нечем.
      //
      // Платили за это дважды. Каждое изменение прилетало столько раз, сколько
      // потоков накопилось, и столько же раз устройство шло за книгой — в
      // журнале службы это пачка одинаковых запросов на одну операцию. А на
      // телефоне за брошенные соединения платит батарея.
      await storage.start(server, glue);
      expect(server.watching).toBe(1);

      await storage.start(server, glue);
      await storage.start(server, glue);

      expect(server.watching).toBe(1);
    });

    it("остановка закрывает подписку", async () => {
      await storage.start(server, glue);
      storage.stop();
      expect(server.watching).toBe(0);
    });
  });

  describe("ожидание первой сверки (settled)", () => {
    it("ждёт, пока запуск заберёт книгу с сервера", async () => {
      server.seed(SLOT, box("чужое"));
      let done = false;
      const waiting = storage.settled(60_000).then(() => (done = true));
      await Promise.resolve();
      expect(done).toBe(false);
      await storage.start(server, glue);
      await storage.flush();
      await waiting;
      expect(done).toBe(true);
      expect(storage.status).toBe("synced");
      expect(await storage.getItem(SLOT)).toEqual(box("чужое"));
    });

    it("уже сверено — не ждёт", async () => {
      await storage.start(server, glue);
      await storage.flush();
      await expect(storage.settled(60_000)).resolves.toBeUndefined();
    });

    it("сервер так и не ответил — отпускает по времени", async () => {
      vi.useFakeTimers();
      try {
        const waiting = storage.settled(5_000);
        vi.advanceTimersByTime(5_000);
        await expect(waiting).resolves.toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("остаётся обычным хранилищем", () => {
    it("читает и пишет без всякого сервера", async () => {
      await storage.setItem("что-нибудь", { a: 1 });
      expect(await storage.getItem("что-нибудь")).toEqual({ a: 1 });
      expect(storage.status).toBe("off");
    });

    it("запись местная и мгновенная: сервер ещё не ответил, а на диске уже есть", async () => {
      // Сервер, который не отвечает вовсе, — так выглядит связь, которая
      // «есть», но висит. Запись обязана вернуться до него, а не после.
      const hanging = {
        list: () => new Promise<never>(() => {}),
        pull: () => new Promise<never>(() => {}),
        push: () => new Promise<never>(() => {}),
        watch: () => () => {}
      };
      await storage.start(hanging, glue);
      await storage.setItem(SLOT, box("а"));
      expect(await device.getItem(SLOT)).toEqual(box("а"));
    });
  });

  describe("что уезжает и что остаётся", () => {
    it("запечатанное уезжает", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      expect(server.peek(SLOT)?.body).toEqual(box("а"));
    });

    it("незапечатанное не уезжает никогда", async () => {
      await storage.start(server, glue);
      // Ровно та форма, в которой лежит ключ книги при «не спрашивать».
      await storage.setItem("financeDevice", { v: 1, bookKey: "секрет" });
      await storage.flush();
      expect(server.peek("financeDevice")).toBeNull();
      expect(server.calls.push).toBe(0);
    });

    it("собственная запись о версиях не уезжает, даже приняв вид шкатулки", async () => {
      await storage.start(server, glue);
      await storage.setItem(SYNC_STATE_KEY, box("подделка"));
      await storage.flush();
      expect(server.peek(SYNC_STATE_KEY)).toBeNull();
    });

    it("копии книги остаются на устройстве", async () => {
      // Обе копии — про эту машину: одна снята перед переводом книги на новую
      // схему, вторая отложена, когда книгу не удалось прочитать. Уезжай они на
      // сервер, каждая заводила бы там ВТОРУЮ ячейку на ту же книгу — то есть
      // хранила бы вторую копию бухгалтерии и разносила бы её по остальным
      // устройствам как ячейку, которой у них нет.
      await storage.start(server, glue);
      await storage.setItem(`${SLOT}${PRE_UPGRADE_SUFFIX}`, box("книга до перевода"));
      await storage.setItem(`${SLOT}${RESCUE_SUFFIX}`, box("книга, которую не прочитали"));
      await storage.flush();

      expect(server.peek(`${SLOT}${PRE_UPGRADE_SUFFIX}`)).toBeNull();
      expect(server.peek(`${SLOT}${RESCUE_SUFFIX}`)).toBeNull();
      expect(server.calls.push).toBe(0);
    });
  });

  describe("когда обогнали", () => {
    it("при спорной продаже не заменяет ни одну из книг и объясняет причину", async () => {
      server.events = false;
      const why = "Сверьте продажи SBER";
      await storage.start(server, async () => { throw new MergeBlockedError(why); });
      server.seed(SLOT, box("на сервере"));
      await storage.setItem(SLOT, box("на устройстве"));
      await storage.flush();
      expect(storage.status).toBe("error");
      expect(storage.mergeProblem).toBe(why);
      expect(server.peek(SLOT)?.body).toEqual(box("на сервере"));
      expect(await device.getItem(SLOT)).toEqual(box("на устройстве"));
    });

    it("отказ при записи — не ошибка, а начало слияния", async () => {
      // События до устройства не дошли — соединение оборвалось. Тогда об
      // обгоне оно узнаёт единственным способом: получив отказ на собственную
      // запись. Это и есть путь, который держит договор без подписки.
      server.events = false;
      await storage.start(server, glue);
      server.seed(SLOT, box("б"));
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      expect(server.calls.rejected).toBeGreaterThan(0);
      expect(server.peek(SLOT)?.body).toEqual(box("а+б"));
      expect(await device.getItem(SLOT)).toEqual(box("а+б"));
    });

    it("слитое без своих правок обратно не отправляется", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      const afterFirst = server.peek(SLOT)?.version ?? 0;

      // Другое устройство дописало своё поверх нашего — нам добавить нечего.
      server.seed(SLOT, box("а+б"));
      await storage.flush();

      expect(await device.getItem(SLOT)).toEqual(box("а+б"));
      // Версия выросла только от чужой записи. Ещё один шаг означал бы, что мы
      // отправили обратно то же самое, а второе устройство ответило бы тем же.
      expect(server.peek(SLOT)?.version).toBe(afterFirst + 1);
    });
  });

  describe("когда связи нет", () => {
    it("копит и отправляет, когда связь вернулась", async () => {
      server.online = false;
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      expect(storage.status).toBe("offline");
      expect(server.peek(SLOT)).toBeNull();

      server.online = true;
      await storage.flush();
      expect(server.peek(SLOT)?.body).toEqual(box("а"));
      expect(storage.status).toBe("synced");
    });

    it("обрыв посреди очереди не уносит с собой остальные ячейки", async () => {
      const OTHER = "localFinanceState_второй";
      // Связи нет с самого начала, чтобы обе ячейки наверняка встали в очередь,
      // а не проскочили по дороге. Иначе сторож зависел бы от того, успела ли
      // первая отправка вклиниться, — то есть проверял бы погоду, а не код.
      server.online = false;
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.setItem(OTHER, box("б"));
      await storage.flush();
      expect(storage.status).toBe("offline");

      server.online = true;
      await storage.flush();

      // Обе на месте. Возьми очередь весь список разом и очисти его заранее —
      // вторая ячейка исчезла бы вместе с первой: в хранилище записана, а
      // отправить её уже некому.
      expect(server.peek(SLOT)?.body).toEqual(box("а"));
      expect(server.peek(OTHER)?.body).toEqual(box("б"));
    });

    it("повтор ставится с растущей задержкой, а не долбит сервер", async () => {
      server.online = false;
      await storage.start(server, glue);

      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      expect(timers.map((t) => t.delayMs)).toEqual([2000]);

      // Срабатывает повтор — и снова упирается в ту же стену.
      timers.shift()?.run();
      await storage.flush();
      expect(timers.map((t) => t.delayMs)).toEqual([4000]);
    });
  });

  describe("очистка на устройстве", () => {
    it("не сносит книгу на сервере", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      await storage.removeItem(SLOT);
      await storage.flush();

      expect(server.peek(SLOT)?.body).toEqual(box("а"));
    });

    it("пустая книга поверх очистки не затирает серверную", async () => {
      // Настоящая последовательность «очистить хранилище»: книга убирается, и
      // на её место тут же ложится пустая. Помни устройство прежний номер
      // версии — сервер принял бы эту пустоту как законное продолжение, и
      // книга исчезла бы у всех, а не только на этой машине.
      server.events = false;
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а+б"));
      await storage.flush();

      await storage.removeItem(SLOT);
      await storage.setItem(SLOT, box("пусто"));
      await storage.flush();

      expect(server.calls.rejected).toBeGreaterThan(0);
      expect(server.peek(SLOT)?.body?.ct).toContain("а");
      expect(server.peek(SLOT)?.body?.ct).toContain("б");
    });
  });

  describe("подписка", () => {
    it("чужая запись приезжает сама, без нашего вопроса", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      server.seed(SLOT, box("б"));
      await storage.flush();

      expect(await device.getItem(SLOT)).toEqual(box("а+б"));
    });

    it("после stop ничего больше не приезжает", async () => {
      await storage.start(server, glue);
      storage.stop();
      const before = server.calls.pull;
      server.seed(SLOT, box("б"));
      await storage.flush();
      expect(server.calls.pull).toBe(before);
      expect(storage.status).toBe("off");
    });
  });

  describe("основа для слияния", () => {
    it("хранится запечатанной и не уезжает обратно на сервер", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      expect(await device.getItem(`${SLOT}${BASE_SUFFIX}`)).toEqual(box("а"));
      expect(server.peek(`${SLOT}${BASE_SUFFIX}`)).toBeNull();
    });

    it("равна тому, что лежит на сервере в запомненной версии", async () => {
      // Это и есть определение общего предка: последняя ОБЩАЯ точка. Разойдись
      // основа с серверной версией хоть раз — слияние начало бы считать чужие
      // правки своими или свои чужими, и делало бы это молча.
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      expect(await device.getItem(`${SLOT}${BASE_SUFFIX}`)).toEqual(server.peek(SLOT)?.body);

      server.seed(SLOT, box("б"));
      await storage.flush();
      expect(await device.getItem(`${SLOT}${BASE_SUFFIX}`)).toEqual(server.peek(SLOT)?.body);

      await storage.setItem(SLOT, box("а+б+своё"));
      await storage.flush();
      expect(await device.getItem(`${SLOT}${BASE_SUFFIX}`)).toEqual(server.peek(SLOT)?.body);
    });

    it("после слияния основа — серверное, даже если отправить не удалось", async () => {
      // Между «уже слил» и «ещё не отправил» книга и основа живут порознь, и
      // обрыв связи оставляет их в этом виде надолго. Окажись основой слитое —
      // на следующем круге чужие правки прочитались бы как «никто не менял».
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      server.writable = false;
      server.seed(SLOT, box("б"));
      await storage.flush();

      expect(await device.getItem(SLOT)).toEqual(box("а+б"));
      expect(await device.getItem(`${SLOT}${BASE_SUFFIX}`)).toEqual(box("б"));
    });

    it("не уезжает на сервер и после перезапуска", async () => {
      // Перезапуск обходит хранилище целиком и отправляет всё запечатанное.
      // Основа запечатана — и уехала бы вместе с книгой, заведя себе ячейку.
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      const again = new SyncingStorageAdapter(device);
      await again.start(server, glue);
      await again.flush();

      expect(server.peek(`${SLOT}${BASE_SUFFIX}`)).toBeNull();
    });

    it("убирается вместе с книгой", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      await storage.removeItem(SLOT);
      expect(await device.getItem(`${SLOT}${BASE_SUFFIX}`)).toBeNull();
    });

    it("передаётся слиянию как третья книга", async () => {
      const seen: Array<unknown> = [];
      const watching: Merge = async (slot, mine, theirs, base) => {
        seen.push(base);
        return glue(slot, mine, theirs, base);
      };
      await storage.start(server, watching);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      server.seed(SLOT, box("а+б"));
      await storage.flush();

      expect(seen).toEqual([box("а")]);
    });
  });

  describe("запись, сделанная ПОКА идёт отправка", () => {
    // Найдено разбором живой поломки, а не придумано. Выглядело это так:
    // человек подключил компьютер к службе, поработал в приложении, потом
    // поставил приложение на телефон — и телефон приехал ПУСТЫМ. При этом на
    // компьютере всё на месте, значок говорит «Всё на сервере», а на службе
    // лежит ячейка первой версии с пустыми данными.
    //
    // Причина — здесь. Отправка убирает ячейку из очереди ПОСЛЕ успеха, и это
    // правильно: иначе оборвавшаяся связь уносила бы очередь с собой. Но
    // очередь — это набор ИМЁН, и запись, сделанная человеком, пока отправка
    // висела на сети, ставила в неё то же самое имя. Убирая имя после успеха,
    // отправка выносила из очереди не отправленное, а как раз новое — и
    // написанное исчезало из очереди навсегда, молча и с состоянием «синхронно».
    //
    // Почему это не всплывало раньше: все прежние проверки пишут ДО того, как
    // поднимут синхронизацию, — и тогда запись и отправка не пересекаются.

    /** Служба, которая даёт вклиниться в середину отправки. */
    class Slow implements SyncTransport {
      readonly inner: FakeSyncServer;
      private during: (() => Promise<void>) | null;

      constructor(inner: FakeSyncServer, during: () => Promise<void>) {
        this.inner = inner;
        this.during = during;
      }

      list() {
        return this.inner.list();
      }
      pull(slot: string) {
        return this.inner.pull(slot);
      }
      watch(onChange: (event: { slot: string; version: number }) => void) {
        return this.inner.watch(onChange);
      }
      async push(slot: string, request: Parameters<FakeSyncServer["push"]>[1]) {
        // Ровно один раз: человек пишет, пока запрос висит на сети.
        const interrupt = this.during;
        this.during = null;
        if (interrupt) await interrupt();
        return this.inner.push(slot, request);
      }
    }

    it("не теряется: она уходит на сервер, а не исчезает из очереди", async () => {
      const slow = new Slow(server, async () => {
        await storage.setItem(SLOT, box("после"));
      });

      await storage.start(slow, glue);
      await storage.setItem(SLOT, box("до"));
      await storage.flush();
      // Второй заход — на случай, если первая отправка честно ушла с «до»:
      // тогда «после» просто стоит следующим в очереди, и это законно.
      await storage.flush();

      expect(server.peek(SLOT)?.body).toEqual(box("после"));
    });

    it("состояние не врёт «всё на сервере», пока что-то не отправлено", async () => {
      // Это вторая половина той же поломки и, пожалуй, худшая. Потерю ещё
      // можно заметить, если сверять устройства; «Всё на сервере» при
      // неотправленном — это прямая ложь человеку в тот момент, когда он
      // решает, можно ли закрывать приложение.
      const slow = new Slow(server, async () => {
        await storage.setItem(SLOT, box("после"));
      });

      await storage.start(slow, glue);
      await storage.setItem(SLOT, box("до"));
      await storage.flush();

      expect(server.peek(SLOT)?.body).toEqual(box("после"));
      expect(storage.status).toBe("synced");
    });
  });

  describe("запись, сделанная ПОКА идёт слияние", () => {
    it("отказ «вас обогнали» не пропускает чужое, если человек писал во время слияния", async () => {
      // Отправка получила отказ вместе с чужой правкой «д» и пошла сливать. Пока
      // сливала, человек записал ещё раз. Прежде слой отбрасывал слитое (это
      // верно — оно затёрло бы новую запись), но при этом сдвигал номер версии
      // и основу на серверные. Следующая отправка шла уже поверх серверной
      // версии — и сервер честно принимал книгу БЕЗ «д»: чужая правка
      // пропадала, а на других устройствах трёхстороннее слияние потом
      // сочло бы её удалённой и убрало и у них.
      server.events = false;
      let interrupt = true;
      const merge: Merge = async (slot, mine, theirs, base) => {
        if (interrupt && mine?.ct === "а+б") {
          interrupt = false;
          await storage.setItem(SLOT, box("а+б+в"));
        }
        return glue(slot, mine, theirs, base);
      };
      await storage.start(server, merge);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      server.seed(SLOT, box("а+д"));
      await storage.setItem(SLOT, box("а+б"));
      await storage.flush();
      await storage.flush();

      expect(interrupt).toBe(false);
      expect(server.peek(SLOT)?.body).toEqual(box("а+б+в+д"));
      expect(await device.getItem(SLOT)).toEqual(box("а+б+в+д"));
    });

    it("две записи подряд до перечитывания сохраняют чужую строку", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      server.seed(SLOT, box("а+б"));
      await storage.flush();

      await storage.setItem(SLOT, box("а+в"));
      await storage.setItem(SLOT, box("а+в+г"));
      await storage.flush();
      expect(await device.getItem(SLOT)).toEqual(box("а+б+в+г"));
      expect(server.peek(SLOT)?.body).toEqual(box("а+б+в+г"));
    });

  it("приём с сервера не затирается поздней записью, которая ещё сливается", async () => {
      // Поздняя запись приложения (поверх уже применённого слияния) сама идёт
      // через долгое слияние. Прежде счётчик записей рос только ПОСЛЕ него, и
      // приём, пришедший в этот промежуток, не видел ничего: клал на диск
      // свежую серверную версию и сдвигал номер. Потом запись приложения
      // дописывалась поверх — без «г», — и следующая отправка стирала «г» и на
      // сервере.
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const merge: Merge = async (slot, mine, theirs, base) => {
        if (mine?.ct === "а+в") await gate;
        return glue(slot, mine, theirs, base);
      };
      await storage.start(server, merge);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      // Приехало чужое «б»; приложение книгу после этого не перечитывало.
      server.seed(SLOT, box("а+б"));
      await storage.flush();
      expect(await device.getItem(SLOT)).toEqual(box("а+б"));

      // Приложение пишет по прочитанному раньше — запись сливается и висит.
      const writing = storage.setItem(SLOT, box("а+в"));
      // Пока она висит, с другого устройства приезжает «г».
      server.seed(SLOT, box("а+б+г"));
      const pumping = storage.flush();
      await new Promise((resolve) => setTimeout(resolve, 0));

      release();
      await writing;
      await pumping;
      await storage.flush();

      expect(server.peek(SLOT)?.body).toEqual(box("а+б+в+г"));
      expect(await device.getItem(SLOT)).toEqual(box("а+б+в+г"));
    });
  });

  describe("версии переживают перезапуск", () => {
    it("второй запуск не перемалывает книгу заново", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      // Перезапуск: новый слой поверх того же устройства.
      const merges = vi.fn(glue);
      const again = new SyncingStorageAdapter(device);
      await again.start(server, merges);
      await again.flush();

      // Версия на сервере та же, что запомнили, — сливать нечего и не с чем.
      // Помни устройство только «что-то когда-то отправляли», оно открывало бы
      // и перемалывало всю книгу при каждом запуске, на телефоне в том числе.
      expect(merges).not.toHaveBeenCalled();
      expect(server.peek(SLOT)?.version).toBe(1);
    });
  });

  describe("состояние показывается наружу", () => {
    it("подписчик слышит переходы", async () => {
      const seen: string[] = [];
      storage.onStatus((status) => seen.push(status));

      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();

      expect(seen).toContain("sending");
      expect(seen.at(-1)).toBe("synced");
    });

    it("ошибка сервера — это не «нет связи»", async () => {
      const broken = {
        ...server,
        list: vi.fn(async () => {
          throw new Error("сервер сломался");
        }),
        pull: vi.fn(async () => {
          throw new Error("сервер сломался");
        }),
        push: vi.fn(async () => {
          throw new Error("сервер сломался");
        }),
        watch: () => () => {}
      };
      await storage.start(broken, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      expect(storage.status).toBe("error");
      // Не «вечно подряд», как при обрыве связи, но и не «никогда»: раньше
      // после ошибки синхронизация вставала до перезапуска приложения.
      expect(timers.map((timer) => timer.delayMs)).toEqual([60_000]);
    });

    it("после ошибки пробует снова и досылает несостоявшееся", async () => {
      let broken = true;
      const flaky: SyncTransport = {
        list: () => (broken ? Promise.reject(new Error("служба перезапускается")) : server.list()),
        pull: (slot) => server.pull(slot),
        push: (slot, request) =>
          broken ? Promise.reject(new Error("служба перезапускается")) : server.push(slot, request),
        watch: () => () => {}
      };
      await storage.start(flaky, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      expect(storage.status).toBe("error");

      broken = false;
      timers.shift()!.run();
      await storage.flush();
      expect(storage.status).toBe("synced");
      expect((await server.pull(SLOT)).body).toEqual(box("а"));
    });

    it("вечная гонка не выпускает запись из очереди", async () => {
      // Три отказа «вас обогнали» подряд раньше только меняли значок, а
      // прогонка снимала ячейку с отправки как отправленную: на устройстве
      // запись есть, на сервере нет, и никто больше за ней не придёт.
      let races = 10;
      const crowded: SyncTransport = {
        list: () => server.list(),
        pull: (slot) => server.pull(slot),
        push: async (slot, request) => {
          if (races-- > 0) {
            const current = await server.pull(slot);
            return {
              ok: false,
              reason: "stale",
              current: {
                ...current,
                version: current.version + races + 1,
                body: box(`чужое${races}`)
              }
            };
          }
          return server.push(slot, request);
        },
        watch: () => () => {}
      };
      await storage.start(crowded, glue);
      await storage.setItem(SLOT, box("моё"));
      await storage.flush();
      expect(storage.status).toBe("error");

      races = 0;
      await storage.catchUp();
      timers.forEach((timer) => timer.run());
      await storage.flush();
      const onServer = (await server.pull(SLOT)).body as SealedBook | null;
      expect(onServer?.ct).toContain("моё");
    });
  });

  describe("сверка со службой", () => {
    it("поток открылся заново — забрать пропущенное без единого события", async () => {
      let reopen: (() => void) | undefined;
      const silent: SyncTransport = {
        list: () => server.list(),
        pull: (slot) => server.pull(slot),
        push: (slot, request) => server.push(slot, request),
        watch: (_onChange, onOpen) => {
          reopen = onOpen;
          return () => {};
        }
      };
      await storage.start(silent, glue);
      await storage.flush();

      // Другое устройство записало, пока потока не было: события не было.
      await server.push(SLOT, { baseVersion: 0, body: box("с телефона") });
      expect(await device.getItem(SLOT)).toBeNull();

      reopen?.();
      await storage.flush();
      expect(await device.getItem(SLOT)).toEqual(box("с телефона"));
    });

    it("сверка во время идущей отправки всё равно спрашивает перечень", async () => {
      // Запись приложения заводит прогонку сразу. Сверка, позванная следом,
      // раньше возвращала обещание ЭТОЙ прогонки — а та перечень уже не
      // спрашивала, и ячейка, заведённая другим устройством, не доезжала.
      await storage.start(server, glue);
      await storage.flush();
      // Событие потеряно — узнать о ячейке можно только сверкой.
      server.events = false;
      server.seed("localFinanceState_второй", box("с компьютера"));

      void storage.setItem(SLOT, box("моё"));
      await Promise.resolve();
      await storage.catchUp();

      expect(await device.getItem("localFinanceState_второй")).toEqual(box("с компьютера"));
    });

    it("сверка не ходит за тем, что уже видела", async () => {
      await server.push(SLOT, { baseVersion: 0, body: box("а") });
      await storage.start(server, glue);
      await storage.flush();
      const pull = vi.spyOn(server, "pull");
      await storage.catchUp();
      expect(pull).not.toHaveBeenCalled();
    });
  });
  describe("ячейка, которую не принять", () => {
    it("не держит очередь: свои правки уезжают, а она ждёт следующего захода", async () => {
      // Раньше испорченная ячейка на сервере (не открылась, слияние отказало)
      // стояла первой в очереди и падала на каждом повторе — и ни одна правка
      // этого устройства больше не уезжала.
      const BROKEN = "localFinanceState_broken";
      server.seed(BROKEN, box("битое"));
      const picky: Merge = async (slot, mine, theirs, base) => {
        if (slot === BROKEN) throw new Error("не открывается");
        return glue(slot, mine, theirs, base);
      };
      await storage.start(server, picky);
      await storage.setItem(SLOT, box("моё"));
      await storage.flush();

      expect(server.peek(SLOT)?.body).toEqual(box("моё"));
      expect(storage.status).toBe("error");
      // Повтор поставлен — не навсегда «ошибка».
      expect(timers.length).toBeGreaterThan(0);
    });

    it("и со своей правкой в ней не держит отправку других", async () => {
      // Разбор 2.8.1: исправление выше касалось только приёма. Правка в
      // самой испорченной ячейке ставила её первой в очередь отправки, сервер
      // отвечал «вас обогнали», слияние падало — и падала вся прогонка.
      const BROKEN = "localFinanceState_broken";
      server.seed(BROKEN, box("битое"));
      const picky: Merge = async (slot, mine, theirs, base) => {
        if (slot === BROKEN) throw new Error("не открывается");
        return glue(slot, mine, theirs, base);
      };
      await storage.start(server, picky);
      await storage.setItem(BROKEN, box("правка"));
      await storage.setItem(SLOT, box("моё"));
      await storage.flush();

      expect(server.peek(SLOT)?.body).toEqual(box("моё"));
      expect(storage.status).toBe("error");
    });
  });

  describe("ошибка, которая не проходит сама", () => {
    it("повторяется всё реже, а не каждую минуту", async () => {
      // Разбор 2.8.1: книга, которую не записать (кончилось место), гоняла с
      // сервера всю книгу раз в минуту, пока открыто приложение.
      const BROKEN = "localFinanceState_broken";
      server.seed(BROKEN, box("битое"));
      const picky: Merge = async (slot, mine, theirs, base) => {
        if (slot === BROKEN) throw new Error("не записывается");
        return glue(slot, mine, theirs, base);
      };
      await storage.start(server, picky);
      await storage.flush();
      const delays: number[] = [];
      for (let round = 0; round < 4; round += 1) {
        const next = timers.shift()!;
        delays.push(next.delayMs);
        next.run();
        await storage.flush();
      }
      expect(delays).toEqual([60_000, 120_000, 240_000, 480_000]);
    });
  });

  describe("правка без связи и перезапуск", () => {
    it("уезжает после перезапуска, а не висит до следующей правки", async () => {
      // Разбор 2.8.1: очередь на отправку жила только в памяти. Правка без
      // связи, потом закрытие приложения — и запуск видел на сервере ту же
      // версию, считал всё сошедшимся и говорил «всё на сервере».
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      server.online = false;
      await storage.setItem(SLOT, box("а+б"));
      await storage.flush();
      storage.stop();
      server.online = true;

      const reopened = new SyncingStorageAdapter(device, (run, delayMs) => {
        timers.push({ run, delayMs });
      });
      await reopened.start(server, glue);
      await reopened.flush();

      expect(server.peek(SLOT)?.body).toEqual(box("а+б"));
      expect(reopened.status).toBe("synced");
    });

    it("отправленное не уезжает заново при каждом запуске", async () => {
      await storage.start(server, glue);
      await storage.setItem(SLOT, box("а"));
      await storage.flush();
      storage.stop();

      const reopened = new SyncingStorageAdapter(device, () => {});
      const push = vi.spyOn(server, "push");
      await reopened.start(server, glue);
      await reopened.flush();
      expect(push).not.toHaveBeenCalled();
    });
  });
});

it("удаляет из очереди снятую до первой отправки запись", async () => {
  const disk = new MemoryStorageAdapter();
  const storage = new SyncingStorageAdapter(disk);
  await storage.start(new FakeSyncServer(), glue);
  await storage.flush();
  storage.stop();
  await storage.setItem(SLOT, box("draft"));
  await storage.removeItem(SLOT);
  expect((await disk.getItem<{ dirty: string[] }>(SYNC_STATE_KEY))?.dirty).toEqual([]);
});
