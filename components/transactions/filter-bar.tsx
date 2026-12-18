"use client";

import { CalendarDays, Check, ChevronDown, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import type { FormEvent, ReactNode, RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { CategoryIcon } from "@/components/category-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ALL_OPTION,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import type { TransactionsPageData } from "@/lib/data";
import type { CategoryOption } from "@/lib/data/demo-seed";
import { formatCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import {
  activeFilterCount,
  applyPeriodPreset,
  describeFilters,
  PERIOD_PRESETS,
  periodIsUnset,
  periodPresetOf,
  periodRange,
  savedFilterParams,
  withFilter,
  type ChipKind,
  type PeriodPresetId
} from "@/lib/transactions/filter-chips";
import { parseCategoryIds } from "@/lib/transactions/filter";
import { cn } from "@/lib/utils";
import { SAVED_FILTERS_KEY, readMine, writeMine } from "@/lib/storage/mine";

type SavedFilter = { name: string; params: string };

/**
 * The filters of the operations list: a title row and a grid of fields under it.
 *
 * Keep category and search visible. Dates, account and type expand together.
 * The screen opens on the current month rather than on the whole ledger: the
 * question people arrive with is what has happened this month. "За всё время"
 * is one click away and says so in the URL, which is how it is told apart from
 * a period nobody has chosen yet.
 *
 * Filtering itself still lives in the URL (see `lib/transactions/filter.ts`) —
 * this is only the remote control for it.
 */
export function TransactionFilterBar({
  categories,
  accounts,
  defaultLimit,
  title
}: {
  categories: CategoryOption[];
  accounts: TransactionsPageData["accounts"];
  defaultLimit: number;
  /** The heading of the filters card — the gear and "clear" share its row. */
  title?: ReactNode;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramsString = searchParams.toString();

  const go = useCallback(
    (next: URLSearchParams | string) => {
      const query = typeof next === "string" ? next : next.toString();
      router.push(query ? `/transactions?${query}` : "/transactions");
    },
    [router]
  );
  const setParam = useCallback(
    (key: string, value: string) => go(withFilter(new URLSearchParams(paramsString), key, value)),
    [go, paramsString]
  );

  const [expanded, setExpanded] = useState(false);
  const debtId = searchParams.get("liabilityId");
  const [query, setQuery] = useDebouncedParam(searchParams.get("q") ?? "", "q", setParam);

  // Arriving with nothing said about a period means the current month — written
  // into the URL rather than assumed, so the dates in the fields, the chips, the
  // list and any link copied out of here all agree on what is being shown.
  useEffect(() => {
    if (!periodIsUnset(new URLSearchParams(paramsString))) return;
    const month = periodRange("thisMonth");
    if (!month) return;
    const next = new URLSearchParams(paramsString);
    next.set("from", month.from);
    next.set("to", month.to);
    router.replace(`/transactions?${next.toString()}`);
  }, [paramsString, router]);

  const preset = periodPresetOf(searchParams);
  const chips = describeFilters(searchParams, {
    categories,
    accounts: accounts.map((account) => ({ id: account.id, label: account.name })),
    label: (kind, value) => chipLabel(t, kind, value, preset)
  });
  const count = activeFilterCount(searchParams);
  const [toolsOpen, setToolsOpen] = useState(false);
  const monthOnly = preset === "thisMonth" && chips.length === 1 && count <= 1;
  const selectedCategories = parseCategoryIds(searchParams.get("categoryId"));
  const type = searchParams.get("type") ?? "ALL";
  const accountId = searchParams.get("accountId") || ALL_OPTION;

  return (
    <div data-open={toolsOpen} data-month={monthOnly} className="ledger-tools grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="ledger-options flex min-h-9 min-w-0 items-center gap-2">
        {title ? <div className="hidden shrink-0 md:block">{title}</div> : null}

        <button type="button" aria-label={t("ux.period")} title={t("ux.period")}
          aria-expanded={expanded} data-testid="tx-period-toggle"
          onClick={() => setExpanded(!expanded)}
          className={cn("inline-flex h-11 min-w-11 md:h-9 md:min-w-9 shrink-0 items-center justify-center gap-2 rounded-md border px-2 text-sm", expanded && "border-primary bg-primary/10 text-primary")}>
          <CalendarDays className="size-4" /><span className="hidden min-[360px]:inline md:hidden xl:inline">{t("tx.period")}</span>
        </button>
        <MoreFilters
          defaultLimit={defaultLimit}
          paramsString={paramsString}
          count={count}
          onGo={go}
          onSetParam={setParam}
        />

        <CategoryFilter
          className="min-w-0 flex-1"
          categories={categories}
          selected={selectedCategories}
          onChange={(ids) => setParam("categoryId", ids.join(","))}
        />
      </div>

      {/* Поля — сеткой, а не строкой с переносом. В строке каждое поле было
          шириной своего текста, ряды кончались где придётся, и правый край
          выходил рваным. В сетке каждый ряд — во всю ширину карточки:
          на телефоне даты — две равные колонки с тире между ними, счёт и тип —
          две равные колонки; на широком экране всё это встаёт в один ряд.
          Колонки — minmax(0, …): иначе поле упёрлось бы в ширину своего
          текста и вылезло за край (сторож — e2e/responsive). */}
      <div className={cn("ledger-range order-2 col-span-full grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]", expanded ? "grid" : "hidden")}>
        {/* The period as the two dates it actually is. A named period fills
            both in (the gear holds the names); typing over one of them keeps
            the other. Пара не разрывается никогда: она — одна клетка сетки со
            своими тремя колонками, и поля в ней всегда равной ширины. */}
        <div className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 lg:col-span-1">
          <Input
            type="date"
            aria-label={t("tx.from")}
            value={searchParams.get("from") ?? ""}
            max={searchParams.get("to") || undefined}
            onChange={(event) => setParam("from", event.target.value)}
            className="h-11 min-w-0 px-1 text-xs sm:h-9 sm:px-2 sm:text-sm"
          />
          <span className="text-muted-foreground" aria-hidden>
            —
          </span>
          <Input
            type="date"
            aria-label={t("tx.to")}
            value={searchParams.get("to") ?? ""}
            min={searchParams.get("from") || undefined}
            onChange={(event) => setParam("to", event.target.value)}
            className="h-11 min-w-0 px-1 text-xs sm:h-9 sm:px-2 sm:text-sm"
          />
        </div>

        <Select
          value={accountId}
          onValueChange={(value) => setParam("accountId", value === ALL_OPTION ? "" : value)}
        >
          <SelectTrigger className="h-9 w-full min-w-0" aria-label={t("tx.account")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_OPTION}>{t("tx.allAccounts")}</SelectItem>
            {accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {account.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={type}
          onValueChange={(value) => setParam("type", value === "ALL" ? "" : value)}
        >
          <SelectTrigger className="h-9 w-full min-w-0" aria-label={t("tx.type")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t("tx.type.all")}</SelectItem>
            <SelectItem value="EXPENSE">{t("tx.type.expense")}</SelectItem>
            <SelectItem value="INCOME">{t("tx.type.income")}</SelectItem>
            {/* Both halves of a transfer are ordinary rows; this picks out the
                pair rather than a type of its own. */}
            <SelectItem value="TRANSFER">{t("tx.type.transfer")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="ledger-search flex min-w-0 gap-1.5">
        {!toolsOpen && <button type="button" aria-label={t("ux.period")} aria-expanded={expanded}
          className={cn("flex h-11 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs md:hidden", expanded && "border-primary bg-primary/10 text-primary")}
          onClick={() => setExpanded(!expanded)}>
          <CalendarDays aria-hidden className="size-4" />
          <span className="hidden min-[380px]:inline">{preset === "thisMonth" ? t("tx.period.thisMonth") : t("tx.period")}</span>
        </button>}
        <button type="button" className="ledger-toggle hidden min-h-11 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium text-primary"
          aria-label={t("ux.tools")} aria-expanded={toolsOpen}
          onClick={() => { setToolsOpen(!toolsOpen); setExpanded(!toolsOpen); }}>
          <SlidersHorizontal className="size-4" />
          {t("tx.filters")}
          {!monthOnly && count > 0 && <span className="num font-semibold">{count}</span>}
        </button>
        <div className="ledger-query relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="tx-search"
          aria-label={t("tx.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("tx.search.placeholder")}
          className="h-11 md:h-9 pl-9 pr-1 md:pr-3"
        />
        {!query ? <span aria-hidden className="ledger-placeholder pointer-events-none absolute left-9 top-1/2 hidden -translate-y-1/2 text-sm text-muted-foreground">{t("tx.search")}</span> : null}
        </div>
      </div>

      {chips.length > 0 || count > 0 ? (
        // Крестик чипа на телефоне — 44 px (tap-target), и чип раздувался в
        // таблетку той же высоты. Отрицательные поля по вертикали оставляют
        // зону нажатия прежней, а сам чип — в строку текста.
        <div data-testid="filter-chips" className="order-4 col-span-full flex flex-wrap items-center gap-1.5 py-0.5">
          {/* «Сбросить» — первым в ряду выбранного, рядом с тем, что он
              снимает, и только когда снимать есть что. В первом ряду ему нет
              места: там заголовок, кнопка фильтров и категории. Сброс
              возвращает к текущему месяцу — к тому, с чем экран открывается. */}
          {count > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground"
              onClick={() => go("")}
            >
              <X className="size-3.5" />
              {t("tx.filters.clearAll")}
            </Button>
          ) : null}
          {([
            ["excludeTransfers", t("ux.skipTransfers")],
            ["includeTransfers", t("rev.withTransfers")],
            ["excludeSales", t("rev.noSales")]
          ] as const).map(([key, label]) => searchParams.get(key) === "1" ? (
            <button key={key} className="min-h-8 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary" type="button" onClick={() => setParam(key, "")}>
              {label} ×
            </button>
          ) : null)}
      {debtId ? <button className="min-h-8 w-fit rounded-full bg-primary/10 px-3 py-1 text-sm text-primary" type="button" onClick={() => setParam("liabilityId", "")}>{t("ux.history")} ×</button> : null}
          {chips.map((chip) => (
            <span
              key={chip.id}
              className="inline-flex items-center gap-1 rounded-full border bg-card py-1 pl-2.5 pr-1.5 text-xs"
            >
              {chip.label}
              <button
                type="button"
                aria-label={`${t("tx.filters.clearOne")}: ${chip.label}`}
                onClick={() => go(chip.next)}
                className="tap-target -my-2.5 inline-flex items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-destructive"
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {/* Resetting everything used to live here too, at the end of a list
              that wraps onto its own lines — the last place the eye lands. It
              is on the bar itself now, beside the controls that set the
              filters; each chip keeps its own ✕ for dropping just one. */}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A text field that writes its parameter a moment after typing stops. One
 * letter is not a filter change, and pushing a URL per keystroke would put a
 * history entry behind every one of them.
 */
function useDebouncedParam(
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

function chipLabel(
  t: (key: string, vars?: Record<string, string | number>) => string,
  kind: ChipKind,
  value: string,
  preset: PeriodPresetId
): string {
  switch (kind) {
    case "q":
      return t("tx.chip.q", { value });
    case "period": {
      if (preset !== "custom") return t(`tx.period.${preset}`);
      const [from, to] = value.split("→");
      if (from && to) return t("tx.chip.range", { from: formatDate(from), to: formatDate(to) });
      if (from) return t("tx.chip.from", { from: formatDate(from) });
      return t("tx.chip.to", { to: formatDate(to) });
    }
    case "type":
      if (value === "INCOME") return t("tx.type.income");
      return value === "TRANSFER" ? t("tx.type.transfer") : t("tx.type.expense");
    case "minAmount":
      return t("tx.chip.min", { amount: formatCurrency(Number(value)) });
    case "maxAmount":
      return t("tx.chip.max", { amount: formatCurrency(Number(value)) });
    case "tag":
      return t("tx.chip.tag", { value });
    default:
      return value;
  }
}

// ── An anchored panel ───────────────────────────────────────────────────────
// Not a modal: the list stays visible and keeps re-filtering underneath while
// the panel is open, which is the whole point of applying on the spot.
function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) close();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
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
function usePlacement(anchor: RefObject<HTMLElement | null>, align: "start" | "end" = "end") {
  return useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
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
        const width = Math.min(node.offsetWidth, screen - gap - start);
        // «end» — правым краем к правому краю кнопки (кнопка у правого края
        // ряда); «start» — левым краем к левому (кнопка в начале ряда).
        let left = align === "start" ? 0 : box.width - width;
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
        const wanted = Math.min(node.scrollHeight, 360);
        const upward = roomBelow < wanted && roomAbove > roomBelow;
        node.style.top = upward ? "auto" : "";
        node.style.bottom = upward ? `${box.height + 4}px` : "";
        node.style.marginTop = upward ? "0" : "";
        node.style.maxHeight = `${upward ? roomAbove : Math.max(220, roomBelow)}px`;
        node.style.overflowY = "auto";
      };
      place();
      window.addEventListener("resize", place);
      return () => window.removeEventListener("resize", place);
    },
    [anchor, align]
  );
}

const TRIGGER =
  "flex h-11 md:h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm transition-colors hover:border-ring/40 focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2";

// ── The gear ────────────────────────────────────────────────────────────────
// What the line has no room for and the owner asks for rarely. Everything here
// applies on the spot too; the panel closes by clicking away from it.
function MoreFilters({
  defaultLimit,
  paramsString,
  count,
  onGo,
  onSetParam
}: {
  defaultLimit: number;
  paramsString: string;
  count: number;
  onGo: (next: URLSearchParams | string) => void;
  onSetParam: (key: string, value: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const panel = usePlacement(ref, "start");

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
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={t("tx.filters")}
        className={cn(TRIGGER, "min-w-11 md:min-w-9 justify-center px-2.5")}
      >
        <SlidersHorizontal className="hidden size-4 md:block" />
        <span className="md:hidden" aria-hidden>•••</span>
        {count > 0 ? (
          <span className="num inline-flex min-w-5 items-center justify-center rounded-full bg-primary/15 px-1.5 text-xs font-semibold text-primary">
            {count}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={panel}
          data-testid="more-filters-panel"
          className="absolute right-0 z-50 mt-1 w-[19rem] max-w-[calc(100vw-1rem)] space-y-3 rounded-md border bg-popover p-3 text-popover-foreground shadow-lg"
        >
          {/* The dates themselves are on the bar; these only fill them in. */}
          <div className="space-y-1.5">
            <Label className="text-xs">{t("tx.period")}</Label>
            <div className="flex flex-wrap gap-1.5">
              {PERIOD_PRESETS.map((id) => (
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
              ))}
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
                value={minAmount}
                onChange={(event) => setMinAmount(event.target.value)}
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
                value={maxAmount}
                onChange={(event) => setMaxAmount(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="flt-tag" className="text-xs">
                {t("tx.tag")}
              </Label>
              <Input
                id="flt-tag"
                className="h-9"
                value={tag}
                onChange={(event) => setTag(event.target.value)}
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
                <SelectContent>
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

          {count > 0 ? (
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
function CategoryFilter({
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
  const panel = usePlacement(ref);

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
        aria-label={t("common.category")}
        className={cn(TRIGGER, "w-full justify-between")}
      >
        <span className={cn("truncate", selected.length === 0 && "text-muted-foreground")}>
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
          className="absolute left-0 z-50 mt-1 max-h-72 w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {categories.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("tx.allCategories")}</p>
          ) : (
            <>
              <div className="mb-1 flex gap-1 border-b px-1 pb-1.5">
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
                    {group.items.map((category) => {
                      const active = selected.includes(category.id);
                      return (
                        <button
                          key={category.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => toggle(category.id)}
                          className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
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
                          <span className="truncate">{category.label}</span>
                        </button>
                      );
                    })}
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
      className="rounded-sm px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-accent"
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
          className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-xs"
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
        <form onSubmit={confirmSave} className="flex items-center gap-1">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("tx.saved.namePlaceholder")}
            className="h-8 w-32"
            autoFocus
          />
          <Button type="submit" size="sm">
            {t("tx.dialog.create")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(false)}>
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
