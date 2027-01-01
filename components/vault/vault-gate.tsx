"use client";

// Ворота перед приложением: пока книга заперта, показываются они, а не экраны.
//
// Именно ВМЕСТО, а не поверх. Пусти мы экраны отрисоваться под замком, каждый
// из них полез бы читать книгу, получил бы «заперто» и показал бы пустоту —
// человек увидел бы приложение без единого счёта и операции и решил бы, что
// всё пропало. Поэтому запертое состояние не пускает вниз ничего.

import { protectPhone } from "@/lib/platform/phone-privacy";
import { useCallback, useEffect, useRef, useState } from "react";

import { VaultChangeWatch } from "@/components/sync/vault-change-watch";
import { FirstRun } from "@/components/vault/first-run";
import { ONBOARDING_STORAGE_KEY } from "@/lib/onboarding";
import { openExtras, closeExtras } from "@/lib/storage/private-extras";
import { readMine, writeMine, currentWho, mineKey } from "@/lib/storage/mine";
import { APP_VERSION } from "@/lib/constants";
import { WHATS_NEW_KEY } from "@/lib/whats-new/seen";
import { UnlockScreen } from "@/components/vault/unlock-screen";
import { useI18n } from "@/lib/i18n/context";
import { WhoIsIt } from "@/components/vault/who-is-it";
import {
  vaultStorage,
  accountService,
  listPeople,
  peopleReady,
  personAlreadyChosen,
  resumeSync,
  stopSync,
  type PersonCard
} from "@/lib/vault/runtime";

type Phase = "error" | "checking" | "who" | "fresh" | "locked" | "open";

export function VaultGate({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("checking");
  const [people, setPeople] = useState<PersonCard[]>([]);

  // Спрашиваем «кто это» РОВНО ОДИН РАЗ за жизнь вкладки. Иначе каждое
  // «vault-changed» — заперли, забыли устройство — возвращало бы человека к
  // выбору, хотя он никуда не уходил.
  const asked = useRef(false);

  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++revision.current;
    try {
      // Сперва — чьи данные открываем, и только потом — заперты ли они.
      //
      // Порядок обязательный. Спроси мы замок раньше, вопрос ушёл бы в
      // хранилище, ещё не знающее, чьё оно, — и человек с заведённым паролем
      // увидел бы первый запуск поверх собственных данных.
      await peopleReady;

      // «Кто это» показывается, только когда людей больше одного.
      //
      // Одному этот экран не говорит ничего и лишь добавляет нажатие к каждому
      // запуску — а укоротить путь до первой операции было смыслом целого
      // выпуска. Удлинять его здесь же было бы смешно.
      //
      // Спрашивается это ПОСЛЕ выбора человека и ДО замка: список уже прочитан,
      // а чей замок открывать — ещё вопрос.
      if (!asked.current && !personAlreadyChosen()) {
        asked.current = true;
        const here = await listPeople();
        if (here.length > 1) {
          setPeople(here);
          void protectPhone("lock");
          setPhase("who");
          return;
        }
      }

      const { status } = await accountService.state();
      // Первому запуску нужно знать, есть ли к кому вернуться: только что
      // добавленный человек попадает сюда, минуя выбор, — и без этого списка
      // уйти обратно к себе ему было бы некуда.
      if (status === "fresh") setPeople(await listPeople());
      if (ticket !== revision.current) return;
      if (status === "unlocked") {
        await openExtras(currentWho(), vaultStorage, mineKey).catch(() => closeExtras());
      } else {
        closeExtras();
        void protectPhone(status === "fresh" ? "switch" : "lock");
      }
      if (ticket !== revision.current) return;
      setPhase(status === "unlocked" ? "open" : status);

      // Синхронизация поднимается ТОЛЬКО на отпертой книге, и это не порядок
      // вызовов, а необходимость: слияние открывает две книги, а ключ живёт в
      // памяти замка. Запущенная раньше, она уткнулась бы в запертое хранилище
      // на первом же приехавшем изменении.
      //
      // Не ждём: сеть не имеет права задерживать появление приложения на
      // экране, и привязки к серверу у большинства нет вовсе.
      if (status === "unlocked") {
        void resumeSync().catch(() => {
          // Сервер недоступен или билет протух — приложение местное и работает
          // без него. Значок связи скажет об этом сам, когда будет что сказать.
        });
      } else {
        // Заперли — синхронизацию останавливаем здесь же, где и поднимаем.
        //
        // Иначе поток событий остаётся висеть, и каждое приехавшее изменение
        // упирается в запертое хранилище: слияние открывает книгу, а ключа в
        // памяти больше нет. Человек при этом видит «ошибка связи», хотя связь
        // в полном порядке — заперта книга. Отправка ничего не теряет: всё
        // ненаписанное остаётся в очереди и уедет, как только отопрут.
        stopSync();
      }
    } catch {
      // Хранилище не открылось вовсе (приватный режим, запрет на запись).
      // До проверки замка содержимое книги не показываем.
      if (ticket === revision.current) {
        closeExtras();
        void protectPhone("lock");
        setPhase("error");
      }
    }
  }, []);

  useEffect(() => {
    // Отложено на микрозадачу: состояние замка узнаётся из хранилища, то есть
    // асинхронно, и трогать его прямо в теле эффекта незачем.
    void Promise.resolve().then(refresh);
    // «Запереть» и «забыть устройство» из настроек доходят сюда этим событием.
    const relock = () => void refresh();
    window.addEventListener("vault-changed", relock);
    return () => window.removeEventListener("vault-changed", relock);
  }, [refresh]);

  // Пока неизвестно — пусто. Не «приложение», не «замок»: показать приложение и
  // через миг сменить его на замок значит мигнуть человеку в лицо, а показать
  // замок тому, у кого его нет, — напугать на ровном месте.
  useEffect(() => {
    if (phase !== "open") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let deadline = 0;
    let active = true;
    let locking = false;
    async function lock() {
      if (!active || locking) return;
      locking = true;
      try {
        if (await accountService.hasPassword() && active) {
          await accountService.lock();
          announceVaultChanged();
        }
      } finally { locking = false; }
    }
    function reset() {
      if (timer) clearTimeout(timer);
      const minutes = Number(readMine("idle-lock"));
      deadline = minutes > 0 ? Date.now() + minutes * 60000 : 0;
      if (deadline) timer = setTimeout(() => void lock(), minutes * 60000);
    }
    function visibility() {
      if ((document.hidden && readMine("idle-lock") === "-1") || (deadline && Date.now() >= deadline)) void lock();
    }
    const events = ["pointerdown", "keydown", "wheel", "idle-lock-change"];
    events.forEach(name => window.addEventListener(name, reset, { passive: true }));
    document.addEventListener("visibilitychange", visibility);
    reset();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      events.forEach(name => window.removeEventListener(name, reset));
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [phase]);

  if (phase === "error")
    return (
      <div role="alert" className="p-6">
        <p>{t("vault.storageUnavailable")}</p>
        <button className="min-h-11 text-primary" onClick={refresh}>
          {t("error.retry")}
        </button>
      </div>
    );
  if (phase === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30" aria-busy="true">
        <span className="sr-only">{t("vault.checking")}</span>
      </div>
    );
  }

  // Источник данных выбран на первом экране — повторять тот же вопрос в
  // обучении незачем: «С нуля или пример?» дважды подряд выглядит как сбой.
  // Первые шаги дальше ведёт «Быстрый старт» на главной, а обучение остаётся
  // в настройках для того, кто захочет.
  function firstRunDone() {
    try {
      writeMine(ONBOARDING_STORAGE_KEY, "1");
      // И «Что нового» — первому запуску нечего сообщать: для него новое всё.
      writeMine(WHATS_NEW_KEY, APP_VERSION);
    } catch {
      /* localStorage недоступен — обучение просто покажется */
    }
    void refresh();
  }

  if (phase === "who") return <WhoIsIt people={people} />;
  if (phase === "fresh") {
    return (
      <FirstRun
        onDone={firstRunDone}
        onLeave={people.length > 1 ? () => setPhase("who") : undefined}
      />
    );
  }
  if (phase === "locked") return <UnlockScreen onDone={refresh} />;
  // Слушатель исхода смены пароля — здесь, в воротах, а не в оболочке экранов:
  // отправка, не доехавшая в прошлый раз, уходит вместе с подъёмом
  // синхронизации (resumeSync выше), и слушать надо уже к этому моменту.
  return (
    <>
      <VaultChangeWatch />
      {children}
    </>
  );
}

/** Сказать воротам, что состояние замка изменилось. */
export function announceVaultChanged(): void {
  window.dispatchEvent(new Event("vault-changed"));
}
