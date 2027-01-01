"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";

import { apiClient } from "@/lib/api/client";
import { onDataChanged } from "@/lib/api/data-events";
import { readPageData, writePageData } from "@/lib/api/page-data-cache";
import type { PathWithQuery, ReadPath, ReadResponses } from "@/lib/api/routes";

type PageData<T> = {
  data: T;
  /**
   * Пришёл ли хоть один настоящий ответ (или есть память о прошлом показе).
   * До этого в `data` — заготовка сборки, то есть нули: «0 ₽» на месте
   * баланса, который просто ещё не прочитан. Экран, которому есть что
   * показать вместо нулей, рисует по этому флагу заглушки.
   */
  ready: boolean;
  failed: boolean;
  reload: () => Promise<void>;
  setData: Dispatch<SetStateAction<T>>;
};

// The server-rendered shell is always empty (see lib/data.ts), so every screen
// loads its real numbers here, from the device's IndexedDB through
// LocalApiClient. `initialData` is only the fallback for a failed read.
//
// Экран, который уже открывали, рисуется сразу теми числами, что показывал в
// прошлый раз, — и обновляется в место, когда придёт свежий ответ. Без этого
// каждый переход начинался с пустой оболочки: числа появлялись через кадр, и
// возврат туда, где только что был, снова показывал нули. Считается всё быстро,
// но пустой кадр от этого не перестаёт быть пустым.
//
// Тип данных выводится из пути (lib/api/routes.ts). Три вида заготовки:
// - того же типа, что ответ пути, — данные этого типа;
// - `null` — экрану до первого ответа честнее не показывать ничего;
// - своего, более узкого типа (экрану нужна часть ответа) — данные этого типа,
//   и компилятор проверяет, что ответ пути под него подходит.
export function useApiPageData<P extends ReadPath>(
  initialData: ReadResponses[P],
  path: PathWithQuery<P>
): PageData<ReadResponses[P]>;
export function useApiPageData<P extends ReadPath>(
  initialData: null,
  path: PathWithQuery<P>
): PageData<ReadResponses[P] | null>;
export function useApiPageData<P extends ReadPath, View>(
  initialData: View & ([ReadResponses[P]] extends [View] ? unknown : never),
  path: PathWithQuery<P>
): PageData<View>;
export function useApiPageData<T>(initialData: T, path: string): PageData<T> {
  const [data, setData] = useState<T>(() => readPageData<T>(path) ?? initialData);
  const [ready, setReady] = useState(() => readPageData<T>(path) !== undefined);
  // Track the latest initialData for error fallback without adding it to
  // effect/callback dependency arrays — avoids a double-fetch on every
  // router.refresh() because that call creates a new object reference even
  // when the server data has not actually changed.
  const [failed, setFailed] = useState(false);
  const initialDataRef = useRef(initialData);
  useEffect(() => {
    initialDataRef.current = initialData;
  }, [initialData]);

  // Смена маршрута в том же смонтированном экране (например, другой месяц в
  // лимитах) — это другие числа. Их надо взять до отрисовки, иначе на кадр
  // покажутся числа прежнего маршрута, что хуже пустоты: пустота видна, а
  // чужая сумма выглядит как своя. Инициализатор useState здесь не поможет —
  // он отработал один раз при монтировании.
  const [lastPath, setLastPath] = useState(path);
  if (lastPath !== path) {
    setLastPath(path);
    // initialData, а не ref: во время отрисовки берём то, что пришло в неё.
    const remembered = readPageData<T>(path);
    setData(remembered ?? initialData);
    setReady(remembered !== undefined);
    setFailed(false);
  }

  const latestRead = useRef({ sequence: 0 });
  const load = useCallback(async () => {
    const ticket = ++latestRead.current.sequence;
    try {
      // Путь проверен сигнатурой выше; здесь он уже просто строка.
      const next = (await apiClient.get(path as ReadPath)) as T;
      if (ticket !== latestRead.current.sequence) return null;
      writePageData(path, next);
      return { next, failed: false };
    } catch {
      if (ticket !== latestRead.current.sequence) return null;
      const cached = readPageData<T>(path);
      return { next: cached ?? initialDataRef.current, failed: cached === undefined };
    }
  }, [path]);

  const reload = useCallback(async () => {
    const result = await load();
    if (!result) return;
    setFailed(result.failed);
    setData(result.next);
    setReady(true);
  }, [load]);

  useEffect(() => {
    const reads = latestRead.current;
    let cancelled = false;
    void (async () => {
      const result = await load();
      if (cancelled || !result) return;
      setFailed(result.failed);
      setData(result.next);
      // И после неудачного чтения тоже: заглушка навсегда хуже честной
      // заготовки, а ошибку покажет тот, кто её поймал.
      setReady(true);
    })();
    return () => {
      cancelled = true;
      reads.sequence++;
    };
  }, [load]);

  // Re-read whenever anything writes to storage. Without this a screen only
  // learns about a change by being unmounted and mounted again, so adding an
  // operation from the quick-add button left the totals and charts on screen
  // showing the figures from before the write.
  useEffect(() => onDataChanged(() => void reload()), [reload]);

  return { data, ready, failed, reload, setData };
}
