"use client";

import { useState, type KeyboardEvent } from "react";

/**
 * «Печатаю — стрелками выбираю — Enter».
 *
 * Так устроен всякий поиск, которым пользуются часто: командная строка, адресная
 * строка браузера, поиск бумаг в банковском приложении. Руки не уходят с
 * клавиатуры, и выбор первой строки стоит одного нажатия.
 *
 * Заведено общим хуком, а не скопировано во второе место: механизм жил в
 * command-palette.tsx, и поиску бумаг нужен ровно он же. Две копии разошлись бы
 * на первой же правке — скажем, когда к стрелкам добавят Home/End.
 *
 * `resetKey` — то, при смене чего подсветка возвращается на первую строку
 * (обычно сам запрос): выдача стала другой, значит и «текущая» строка в ней
 * другая. Сделано присваиванием во время отрисовки, а не эффектом, чтобы не
 * было кадра со старой подсветкой на новом списке.
 */
export function useListKeyboard<T>(items: T[], onPick: (item: T) => void, resetKey: unknown) {
  const [activeIndex, setActiveIndex] = useState(0);

  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setActiveIndex(0);
  }

  // Список мог укоротиться под уже выбранным номером — тогда подсветка стоит на
  // пустом месте, и Enter не сделал бы ничего.
  const last = Math.max(0, items.length - 1);
  const safeIndex = Math.min(activeIndex, last);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !items.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(Math.min(safeIndex + 1, last));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(Math.max(safeIndex - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[safeIndex];
      if (item !== undefined) onPick(item);
    }
  }

  return { activeIndex: safeIndex, setActiveIndex, onKeyDown };
}
