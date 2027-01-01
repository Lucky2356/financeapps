"use client";

import { Check, ChevronDown, Settings, SlidersHorizontal, Star, X } from "lucide-react";
import type { FormEvent, ReactNode, RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { CategoryIcon } from "@/components/category-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import type { CategoryOption } from "@/lib/data/demo-seed";
import { useI18n } from "@/lib/i18n/context";
import {
  applyPeriodPreset,
  PERIOD_PRESETS,
  periodPresetOf,
  savedFilterParams
} from "@/lib/transactions/filter-chips";
import { cn } from "@/lib/utils";
import { SAVED_FILTERS_KEY, readMine, writeMine } from "@/lib/storage/mine";

/**
 * A text field that writes its parameter a moment after typing stops. One
 * letter is not a filter change, and pushing a URL per keystroke would put a
 * history entry behind every one of them.
 */
export function useDebouncedParam(
  current: string,
  key: string,
  setParam: (key: string, value: string) => void
) {
  const [value, setValue] = useState(current);
  const known = useRef(current);

  // The URL can also change from elsewhere — a chip's cross, "clear all", a
  // saved filter. Follow it, but only when it is genuinely someone else's
  // change, or the field would fight the person typing into it.
  useEffect(() => {
    if (current === known.current) return;
    known.current = current;
    setValue(current);
  }, [current]);

  useEffect(() => {
    if (value === current) return;
    const timer = setTimeout(() => {
      known.current = value;
      setParam(key, value);
    }, 350);
    return () => clearTimeout(timer);
  }, [value, current, key, setParam]);

  return [value, setValue] as const;
}

type SavedFilter = { name: string; params: string };

// ── An anchored panel ───────────────────────────────────────────────────────
// Not a modal: the list stays visible and keeps re-filtering underneath while
// the panel is open, which is the whole point of applying on the spot.
function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      // An inline section in the phone dialog must not move the pressed
      // control between pointerdown and click.
      if (ref.current?.closest('[data-testid="mobile-filters"]')) return;
      // Select lists are portalled to body. Dismissing its parent at
      // pointerdown unmounts the option before Radix can process pointerup.
      if (event.target instanceof Element && event.target.closest("[data-ledger-select]"))
        return;
      if (!ref.current?.contains(event.target as Node)) close();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest("[data-ledger-select]"))
        return;
      if (ref.current?.contains(event.target as Node)) {
        ref.current.querySelector("button")?.focus({ preventScroll: true });
      }
      close();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

/**
 * Поставить панель так, чтобы она целиком помещалась на экране.
 *
 * Панель висела на правом краю своей кнопки и раскрывалась влево. На телефоне
 * ряд фильтров переносится, кнопка оказывается у ЛЕВОГО края экрана — и панель
 * уезжала за него: половины не видно, и нажать нечего. Теперь при открытии
 * меряем, где кнопка, и сдвигаем панель в пределы экрана по ширине, а по
 * высоте ограничиваем местом до нижней панели навигации — дальше она
 * прокручивается сама.
 *
 * Стиль пишется прямо в узел из ref-функции, а не через состояние: она
 * срабатывает, как только панель появилась, ДО отрисовки, — иначе панель на
 * кадр мелькнула бы за краем.
 */
function usePlacement(anchor: RefObject<HTMLElement | null>, category = false) {
  return useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const scroll = node.parentElement?.closest<HTMLElement>("[data-filter-scroll]");
      if (scroll) {
        // Reveal the expanded controls above the fixed Apply row, keeping
        // their trigger in view. Do not scroll the underlying ledger.
        const frame = requestAnimationFrame(() => {
          const field = anchor.current;
          if (!field) return;
          const area = scroll.getBoundingClientRect();
          const box = field.getBoundingClientRect();
          const delta = Math.min(box.top - area.top - 4, box.bottom - area.bottom + 4);
          if (delta > 0) scroll.scrollTop += delta;
        });
        return () => cancelAnimationFrame(frame);
      }
      const place = () => {
        const box = anchor.current?.getBoundingClientRect();
        if (!box) return;
        const gap = 8;
        const screen = document.documentElement.clientWidth;
        // Левая граница — не край экрана, а край содержимого: на ПК слева
        // боковое меню, и панель, прижатая к краю экрана, уходила под него —
        // меню перехватывало нажатия, и галочки в панели было не нажать.
        const content = anchor.current?.closest("main")?.getBoundingClientRect().left ?? 0;
        const start = Math.max(gap, content + gap);
        const available = Math.max(0, screen - gap - start);
        if (!category) node.style.maxWidth = available + "px";
        const width = Math.min(category ? Math.max(box.width, 320) : node.offsetWidth, available);
        if (category) node.style.width = width + "px";
        let left = category ? 0 : box.width - width;
        left = Math.min(left, screen - gap - width - box.left);
        left = Math.max(left, start - box.left);
        node.style.left = `${left}px`;
        node.style.right = "auto";
        // Нижняя панель навигации на телефоне — около 5.5rem; на ПК её нет.
        // Сверху — шапка приложения.
        const phone = screen < 768;
        const roomBelow = window.innerHeight - box.bottom - (phone ? 96 : gap * 2);
        const roomAbove = box.top - (phone ? 72 : gap * 2);
        // Кнопка у нижнего края экрана (долистали до фильтров и нажали):
        // вниз панели места нет, и она уходила под нижнюю панель навигации.
        // Тогда она раскрывается вверх, если там места больше.
        const cap = category ? Math.min(520, window.innerHeight * 0.6) : window.innerHeight;
        const wanted = Math.min(node.scrollHeight, cap);
        const upward = roomBelow < wanted && roomAbove > roomBelow;
        node.style.top = upward ? "auto" : "";
        node.style.bottom = upward ? `${box.height + 4}px` : "";
        node.style.marginTop = upward ? "0" : "";
        node.style.maxHeight = Math.max(0, Math.min(cap, upward ? roomAbove : roomBelow)) + "px";
        node.style.overflowY = "auto";
      };
      place();
      const observer = new ResizeObserver(place);
      if (anchor.current) observer.observe(anchor.current);
      window.addEventListener("resize", place);
      window.addEventListener("scroll", place, { passive: true });
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", place);
        window.removeEventListener("scroll", place);
      };
    },
    [anchor, category]
  );
}

const TRIGGER =
  "flex h-11 md:h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm transition-colors hover:border-ring/40 focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2";

// ── The gear ────────────────────────────────────────────────────────────────
// What the line has no room for and the owner asks for rarely. Everything here
// applies on the spot too; the panel closes by clicking away from it.
export function MoreFilters({
  defaultLimit,
  draft = false,
  overflow,
  paramsString,
  count,
  onGo,
  onSetParam
}: {
  defaultLimit: number;
  draft?: boolean;
  overflow?: ReactNode;
  paramsString: string;
  count: number;
  onGo: (next: URLSearchParams | string) => void;
  onSetParam: (key: string, value: string) => void;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const panel = usePlacement(ref);

  const params = new URLSearchParams(paramsString);
  const [minAmount, setMinAmount] = useDebouncedParam(
    params.get("minAmount") ?? "",
    "minAmount",
    onSetParam
  );
  const [maxAmount, setMaxAmount] = useDebouncedParam(
    params.get("maxAmount") ?? "",
    "maxAmount",
    onSetParam
  );
  const [tag, setTag] = useDebouncedParam(params.get("tag") ?? "", "tag", onSetParam);
  // The list's own default is 20, which was not among the sizes on offer — so
  // the control sat there empty until something was picked. Whatever size is
  // actually in force is listed, even when it is not one of the three.
  //
  // Галочки «На одной странице» больше нет: она была нужна только затем, чтобы
  // сумма над списком сходилась с аналитикой, а итоги теперь считаются по всем
  // операциям под фильтром, сколько бы их ни было на странице. `limit=all` из
  // старой ссылки или сохранённого фильтра список понимает по-прежнему; размер
  // страницы тогда просто не выбран, и выбор любого возвращает разбивку.
  const pageSize = params.get("limit") ?? String(defaultLimit);
  const pageSizes = [...new Set([pageSize, "20", "50", "100"])]
    .filter((size) => Number(size) > 0)
    .sort((a, b) => Number(a) - Number(b));

  return (
    <div className="ledger-gear relative max-md:order-last" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={draft ? t("tx.advanced") : t("tx.filters")}
        className={cn(TRIGGER, "relative min-w-11 md:min-w-9 justify-center px-2.5 max-md:w-full")}
      >
        {draft ? <SlidersHorizontal className="hidden size-4 md:block" /> : <Settings className="size-[1.125rem]" />}
        <span className="md:hidden" aria-hidden>
          {t("tx.advanced")}
        </span>
        {count > 0 && !draft ? (
          <span className="num absolute -right-2 -top-2 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground">
            {count}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={panel}
          data-filter-scroll={draft ? undefined : ""}
          data-testid="more-filters-panel"
          className="max-md:static max-md:w-full max-md:shadow-none absolute right-0 z-50 mt-1 w-[19rem] max-w-[calc(100vw-1rem)] space-y-3 rounded-md border bg-popover p-3 text-popover-foreground shadow-lg"
        >
          {overflow}
          <div className="space-y-1.5">
            <Label className="text-xs">{t("tx.period")}</Label>
            <div className="flex flex-wrap gap-1.5">
              {PERIOD_PRESETS.filter((id) => !draft || !["all", "thisMonth"].includes(id)).map(
                (id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onGo(applyPeriodPreset(new URLSearchParams(params), id))}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs transition-colors hover:bg-muted",
                      periodPresetOf(params) === id && "border-primary bg-primary/10 text-primary"
                    )}
                  >
                    {t(`tx.period.${id}`)}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="flt-min" className="text-xs">
                {t("tx.minAmount")}
              </Label>
              <Input
                id="flt-min"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="0"
                className="h-9"
                value={draft ? (params.get("minAmount") ?? "") : minAmount}
                onChange={(event) =>
                  draft
                    ? onSetParam("minAmount", event.target.value)
                    : setMinAmount(event.target.value)
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="flt-max" className="text-xs">
                {t("tx.maxAmount")}
              </Label>
              <Input
                id="flt-max"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="∞"
                className="h-9"
                value={draft ? (params.get("maxAmount") ?? "") : maxAmount}
                onChange={(event) =>
                  draft
                    ? onSetParam("maxAmount", event.target.value)
                    : setMaxAmount(event.target.value)
                }
              />
            </div>
            <div className="space-y-1.5">
              {Number(draft ? params.get("minAmount") : minAmount) > Number((draft ? params.get("maxAmount") : maxAmount) || Infinity) && (
                <p className="text-sm text-destructive" role="alert">{locale === "en" ? "Minimum amount exceeds maximum. Check both amounts." : "Сумма «от» больше суммы «до». Проверьте диапазон."}</p>
              )}
              <Label htmlFor="flt-tag" className="text-xs">
                {t("tx.tag")}
              </Label>
              <Input
                id="flt-tag"
                className="h-9"
                value={draft ? (params.get("tag") ?? "") : tag}
                onChange={(event) =>
                  draft ? onSetParam("tag", event.target.value) : setTag(event.target.value)
                }
                placeholder={t("tx.tagPlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="flt-limit" className="text-xs">
                {t("tx.perPage")}
              </Label>
              <Select value={pageSize} onValueChange={(value) => onSetParam("limit", value)}>
                <SelectTrigger id="flt-limit" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent data-ledger-select="">
                  {pageSizes.map((size) => (
                    <SelectItem key={size} value={size}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <SavedFilters
            currentParams={paramsString}
            onApply={(value) => {
              onGo(value);
              close();
            }}
          />

          {count > 0 && !draft ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => {
                onGo("");
                close();
              }}
            >
              {t("tx.filters.clearAll")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// Multi-category filter. Income and spending are listed apart on purpose: some
// names exist on both sides — "Переводы" most of all — and a flat list gave no
// way to tell which one you were ticking.
export function CategoryFilter({
  categories,
  selected,
  onChange,
  className
}: {
  categories: CategoryOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const panel = usePlacement(ref, true);

  function toggle(categoryId: string) {
    onChange(
      selected.includes(categoryId)
        ? selected.filter((id) => id !== categoryId)
        : [...selected, categoryId]
    );
  }

  const groups = [
    { kind: "INCOME" as const, title: t("cat.income") },
    { kind: "EXPENSE" as const, title: t("cat.expense") }
  ]
    .map((group) => ({
      ...group,
      items: categories.filter((category) => category.kind === group.kind)
    }))
    .filter((group) => group.items.length > 0);

  const allIds = categories.map((category) => category.id);
  const only = selected.length === 1 ? categories.find((item) => item.id === selected[0]) : null;
  const label =
    selected.length === 0
      ? t("tx.allCategories")
      : (only?.label ?? t("tx.categoriesSelected", { count: selected.length }));

  return (
    <div className={cn("relative min-w-0", className)} ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        title={label}
        aria-label={t("common.category")}
        className={cn(TRIGGER, "h-auto min-h-11 w-full justify-between py-1 md:h-auto md:min-h-9")}
      >
        <span
          className={cn(
            "min-w-0 text-left [overflow-wrap:anywhere]",
            selected.length === 0 && "text-muted-foreground"
          )}
        >
          {label}
        </span>
        <ChevronDown
          className={cn("size-4 shrink-0 opacity-60 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div
          ref={panel}
          data-testid="category-filter-menu"
          className="max-md:static max-md:w-full max-md:shadow-none absolute left-0 z-50 mt-1 max-h-72 w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {categories.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("tx.allCategories")}</p>
          ) : (
            <>
              <div className="sticky -top-1 z-10 mb-1 flex flex-wrap gap-1 border-b bg-popover px-1 py-1">
                <BulkButton onClick={() => onChange(allIds)}>{t("tx.checkAll")}</BulkButton>
                <BulkButton onClick={() => onChange([])}>{t("tx.uncheckAll")}</BulkButton>
              </div>
              {groups.map((group) => {
                const groupIds = group.items.map((category) => category.id);
                const allPicked = groupIds.every((groupId) => selected.includes(groupId));
                return (
                  <div key={group.kind} className="mb-1 last:mb-0">
                    <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-1.5">
                      <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        {group.title}
                      </span>
                      <BulkButton
                        onClick={() =>
                          onChange(
                            allPicked
                              ? selected.filter((id) => !groupIds.includes(id))
                              : [...new Set([...selected, ...groupIds])]
                          )
                        }
                      >
                        {allPicked ? t("tx.uncheckAll") : t("tx.checkAll")}
                      </BulkButton>
                    </div>
                    <div role="listbox" aria-label={group.title} aria-multiselectable="true">
                      {group.items.map((category) => {
                        const active = selected.includes(category.id);
                        return (
                          <button
                            key={category.id}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => toggle(category.id)}
                            className="flex w-full scroll-mt-14 items-center gap-2 rounded-sm px-2 py-1.5 max-md:min-h-11 text-left text-sm hover:bg-primary/10"
                          >
                            <span
                              className={cn(
                                "flex size-4 shrink-0 items-center justify-center rounded border",
                                active
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-input"
                              )}
                            >
                              {active ? <Check className="size-3" /> : null}
                            </span>
                            <span
                              className="flex size-5 shrink-0 items-center justify-center rounded-full text-white"
                              style={{ backgroundColor: category.color }}
                            >
                              <CategoryIcon name={category.icon} className="size-3" />
                            </span>
                            <span className="min-w-0 [overflow-wrap:anywhere]">
                              {category.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function BulkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
    >
      {children}
    </button>
  );
}

// Named filter presets persisted in localStorage. Saving snapshots the currently
// applied URL params; applying navigates to them. No server involved.
function SavedFilters({
  currentParams,
  onApply
}: {
  currentParams: string;
  onApply: (params: string) => void;
}) {
  const { t } = useI18n();
  const [saved, setSaved] = useState<SavedFilter[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = readMine(SAVED_FILTERS_KEY);
    } catch {
      raw = null;
    }
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as SavedFilter[];
      if (Array.isArray(parsed)) void Promise.resolve().then(() => setSaved(parsed));
    } catch {
      /* ignore malformed */
    }
  }, []);

  function persist(next: SavedFilter[]) {
    setSaved(next);
    try {
      writeMine(SAVED_FILTERS_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
  }

  function confirmSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    persist([
      ...saved.filter((filter) => filter.name !== trimmed),
      { name: trimmed, params: savedFilterParams(currentParams) }
    ]);
    setName("");
    setNaming(false);
    toast.success(t("tx.saved.savedToast"));
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5">
      <span className="text-xs font-medium text-muted-foreground">{t("tx.saved.title")}</span>
      {saved.map((filter) => (
        <span
          key={filter.name}
          className="inline-flex max-w-full items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-xs [overflow-wrap:anywhere]"
        >
          <button
            type="button"
            className="hover:text-primary"
            onClick={() => onApply(savedFilterParams(filter.params))}
          >
            {filter.name}
          </button>
          <button
            type="button"
            aria-label={t("common.delete")}
            className="text-muted-foreground hover:text-destructive"
            onClick={() => persist(saved.filter((item) => item.name !== filter.name))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      {naming ? (
        <form onSubmit={confirmSave} className="flex w-full min-w-0 flex-wrap gap-2">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("tx.saved.namePlaceholder")}
            className="h-10 w-full min-w-0"
            aria-label={t("tx.saved.namePlaceholder")}
            onFocus={(event) => event.currentTarget.form?.scrollIntoView({ block: "nearest" })}
            autoFocus
          />
          <Button
            type="submit"
            size="sm"
            className="min-h-10 flex-[1_1_5rem] px-2"
            disabled={!name.trim()}
          >
            {t("tx.dialog.create")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="min-h-10 flex-[1_1_5rem] px-2"
            variant="ghost"
            onClick={() => setNaming(false)}
          >
            {t("tx.dialog.cancel")}
          </Button>
        </form>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (!currentParams) {
              toast.info(t("tx.saved.empty"));
              return;
            }
            setNaming(true);
          }}
        >
          <Star className="size-3.5" />
          {t("tx.saved.save")}
        </Button>
      )}
    </div>
  );
}
