"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight, SquareFunction } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { FreeShown } from "@/lib/sheet/free-grid";
import { columnName } from "@/lib/sheet/free-grid";
import { cn } from "@/lib/utils";

export function monthLayout(inputs: ReadonlyMap<string, string>, rows: number, cols: number) {
  for (let header = 0; header < Math.min(rows, 20); header++) {
    if (!/^(месяц|month|дата|date)$/i.test(inputs.get(header + "|0")?.trim() ?? "")) continue;
    const months: { r: number; date: string; stamp: number }[] = [];
    for (let r = header + 1; r < rows; r++) {
      const date = inputs.get(r + "|0")?.trim() ?? "";
      const parts = /^\d\d\.(\d\d)\.(\d{4})$/.exec(date);
      if (parts) months.push({ r, date, stamp: Number(parts[2]) * 12 + Number(parts[1]) - 1 });
    }
    if (!months.length) continue;
    const headings = Array.from({ length: cols - 1 }, (_, i) => ({
      c: i + 1,
      name: inputs.get(header + "|" + (i + 1))?.trim() ?? ""
    })).filter((h) => h.name || months.some((m) => inputs.has(m.r + "|" + h.c)));
    if (!headings.length) continue;
    return { header, months, headings };
  }
  return null;
}
export function ExcelMonth({
  layout,
  inputs,
  values,
  save,
  number,
  hidden
}: {
  layout: NonNullable<ReturnType<typeof monthLayout>>;
  inputs: Map<string, string>;
  values: Map<string, FreeShown>;
  save: (cells: Array<{ r: number; c: number; input: string }>) => Promise<void>;
  number: (n: number) => string;
  hidden: boolean;
}) {
  const { t, locale } = useI18n();
  const { headings, months } = layout;
  const [chosen, setChosen] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ c: number; input: string; name: string } | null>(null);
  const now = new Date();
  const stamp = now.getFullYear() * 12 + now.getMonth();
  const nearest = months.reduce((a, b) =>
    Math.abs(a.stamp - stamp) < Math.abs(b.stamp - stamp) ? a : b
  );
  const index = months.findIndex((m) => m.r === (chosen ?? nearest.r));
  const at = index < 0 ? 0 : index;
  const { r } = months[at];
  const highlights = headings.filter((h) =>
    /^(остаток|доходы?|расходы?( чистые)?|итог|всего|balance|income|expenses?|total)$/i.test(h.name)
  );
  function field({ name, c }: { name: string; c: number }, hero = false) {
    const key = r + "|" + c;
    const cell = values.get(key);
    const input = inputs.get(key) ?? "";
    const amount = cell?.value;
    const title = name || columnName(c);
    return (
      <button
        type="button"
        disabled={hidden}
        key={c}
        className={cn(
          "flex min-w-0 flex-wrap items-center justify-between gap-2 p-3 text-left text-sm transition-colors [overflow-wrap:anywhere] hover:bg-primary/10",
          hero && "flex-col items-start rounded-xl bg-card p-4"
        )}
        data-testid={"month-" + columnName(c) + (r + 1)}
        onClick={() => setEditing({ c, input, name: title })}
      >
        <span
          className={cn(
            "inline-flex min-w-0 items-center gap-1.5",
            hero && "text-muted-foreground"
          )}
        >
          {title}
          {input.startsWith("=") && (
            <SquareFunction aria-hidden className="size-4 shrink-0 text-primary" />
          )}
        </span>
        <strong
          className={cn(
            "tabular-nums",
            hero ? "text-xl" : "font-medium",
            amount != null && amount < 0 ? "text-destructive" : hero && "text-primary"
          )}
        >
          {hidden ? "••••" : cell?.error ? "#!" : amount != null ? number(amount) : input || "—"}
        </strong>
      </button>
    );
  }
  return (
    <div className="space-y-3" data-testid="excel-month">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("wb.moveLeft")}
            disabled={at === 0}
            onClick={() => setChosen(months[at - 1].r)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Select value={String(r)} onValueChange={(v) => setChosen(Number(v))}>
            <SelectTrigger aria-label={t("wb.jump")} className="min-w-0 sm:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map((m) => (
                <SelectItem key={m.r} value={String(m.r)}>
                  {new Date(Math.floor(m.stamp / 12), m.stamp % 12, 1).toLocaleDateString(
                    locale === "en" ? "en-GB" : "ru-RU",
                    { month: "long", year: "numeric" }
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("wb.moveRight")}
            disabled={at === months.length - 1}
            onClick={() => setChosen(months[at + 1].r)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("wb.cellHelp")}</p>
      </div>
      {highlights.length > 0 && (
        <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
          {highlights.map((h) => field(h, true))}
        </div>
      )}
      <div className="grid divide-y overflow-hidden rounded-xl bg-card md:grid-cols-2 md:divide-x">
        {headings.filter((h) => !highlights.includes(h)).map((h) => field(h))}
      </div>
      <Dialog
        open={!!editing}
        onOpenChange={(v) => {
          if (!v) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing?.name} · {editing && columnName(editing.c) + (r + 1)}
            </DialogTitle>
          </DialogHeader>
          {editing && (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void save([{ r, c: editing.c, input: editing.input }]);
                setEditing(null);
              }}
            >
              <Input
                autoFocus
                maxLength={500}
                aria-label={editing.name}
                value={editing.input}
                onChange={(event) => setEditing({ ...editing, input: event.target.value })}
              />
              <DialogFooter>
                <Button type="submit">{t("wb.apply")}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
