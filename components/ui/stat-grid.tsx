import type { ReactNode } from "react";

// The "Обзор" block: a heading and a grid of stat tiles — two per row on a
// phone, four on a desktop. Every screen uses the same one so the second block
// of every screen looks identical.
//
// Четыре плитки начинались с xl (1280), и своё же окно приложения — 1280 минус
// полоса прокрутки, то есть 1265 — до этого не дотягивало: на компьютере всегда
// было по две. Считать надо от ширины содержимого, а не окна (см. комментарий в
// components/layout-shell.tsx).
//
// Шести колонок на широком мониторе больше нет. Плиток на каждом экране ровно
// четыре (это проверяет e2e/screens.spec.ts), и с 2xl — то есть с окна 1536,
// а это любой монитор Full HD — они занимали две трети ряда, справа пустовали
// две колонки. Четыре в ряд и на 4K читаются лучше, чем пустота.
export function StatGrid({
  title,
  actions,
  children
}: {
  title?: string;
  /** The screen's own controls, put on the heading line rather than a row of
      their own — two half-empty strips before any content is a lot of screen
      spent on a checkbox and a button. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="stat-group">
      {title || actions ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="text-[15px] font-semibold">{title}</h2> : <span />}
          {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
        </div>
      ) : null}
      <div data-testid="stat-grid" className="stat-grid grid gap-3">
        {children}
      </div>
    </section>
  );
}
