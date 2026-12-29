"use client";

import { format } from "date-fns";
import { Plus, Repeat, History, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { apiClient } from "@/lib/api/client";
import type { BudgetsPageData } from "@/lib/data";
import { paymentCurrency } from "@/lib/format";
import { cn, roundMoney } from "@/lib/utils";
import { effectiveLimit } from "@/lib/budget-rollover";
import { useI18n } from "@/lib/i18n/context";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { CategoryDialog } from "@/components/categories/category-dialog";
import { AmountInput } from "@/components/ui/amount-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { BudgetMonthPicker, BudgetProgress } from "@/components/budgets/budget-controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@/components/ui/table";
import { InfoHint } from "@/components/info-hint";

export function BudgetManager({
  data,
  month
}: {
  data: BudgetsPageData;
  /**
   * Выбранный месяц, когда его держит страница (BudgetsScreen): шапка с итогами
   * над списком должна показывать тот же месяц, что и список. Без него —
   * свой собственный выбор, как раньше.
   */
  month?: string;
}) {
  const router = useRouter();
  const { t } = useI18n();
  // Month selection is purely client-side — no URL params needed.
  // This keeps the budget page statically exportable for Tauri/Capacitor builds.
  //
  // And that is exactly why the month cannot come from `data`: the shell is
  // rendered when the app is BUILT, so `data.selectedMonth` is the month of the
  // release, not the month it is opened in. An app built in August opened the
  // limits on August for the whole of September — while the month list beside
  // it, which reads the real clock, already offered September. The device's own
  // date is the only one that means anything here.
  const [ownMonth, setOwnMonth] = useState(() => format(new Date(), "yyyy-MM"));
  const selectedMonth = month ?? ownMonth;
  const today = new Date();
  const daysLeft = selectedMonth === format(today, "yyyy-MM")
    ? new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() - today.getDate() + 1
    : 0;
  const apiPath = `/budgets?month=${selectedMonth}` as const;
  const { data: pageData, reload } = useApiPageData(data, apiPath);

  const { run } = useApiMutation();
  const confirm = useConfirm();
  const [categoryOpen, setCategoryOpen] = useState(false);
  // A limit belongs to a month, so the list it opens has to be that month —
  // said in the address rather than left to the ledger's own default.
  const ledgerLink = (categoryId: string) => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const day = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const from = day(new Date(year, month - 1, 1));
    const to = day(new Date(year, month, 0));
    return `/transactions?categoryId=${encodeURIComponent(categoryId)}&type=EXPENSE&from=${from}&to=${to}`;
  };
  async function refresh() {
    await reload();
    router.refresh();
  }

  // Create a category straight from the budgets screen; the list reloads so the
  // new category immediately gets a limit row.
  async function submitCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    await run(() => apiClient.post("/categories", payload), {
      success: t("cat.toast.added"),
      error: t("cat.toast.saveError"),
      onSuccess: async () => {
        setCategoryOpen(false);
        await refresh();
      }
    });
  }

  // Auto-save a single category limit (no explicit save button; silent success).
  async function saveLimit(categoryId: string, limitAmount: number) {
    await run(
      () =>
        apiClient.post("/budgets", {
          categoryId,
          limitAmount: String(limitAmount),
          month: selectedMonth
        }),
      {
        error: t("bud.toast.saveError"),
        onSuccess: refresh
      }
    );
  }

  // Toggle carry-over of the previous month's remainder into this category.
  async function toggleRollover(budget: BudgetsPageData["budgets"][number]) {
    await run(
      () =>
        apiClient.post("/budgets", {
          categoryId: budget.categoryId,
          limitAmount: String(budget.limitAmount),
          rollover: !budget.rollover,
          month: selectedMonth
        }),
      {
        success: budget.rollover ? t("bud.toast.rolloverOff") : t("bud.toast.rolloverOn"),
        error: t("bud.toast.rolloverError"),
        onSuccess: refresh
      }
    );
  }

  async function resetBudget(budget: BudgetsPageData["budgets"][number]) {
    const confirmed = await confirm({
      title: t("bud.reset.title"),
      description: t("bud.reset.desc", { name: budget.category }),
      confirmLabel: t("bud.reset.confirm"),
      destructive: true
    });
    if (!confirmed) return;
    await run(
      () =>
        apiClient.post("/budgets", {
          categoryId: budget.categoryId,
          limitAmount: 0,
          month: selectedMonth
        }),
      {
        success: t("bud.toast.reset"),
        error: t("bud.toast.resetError"),
        onSuccess: refresh
      }
    );
  }

  // Fill limits for categories that have none yet, using the average spend
  // suggestion (history → budgets). Existing limits are left untouched.
  async function fillSuggestedLimits() {
    const targets = pageData.budgets.filter(
      (budget) => budget.limitAmount === 0 && budget.suggestedLimit > 0
    );
    if (targets.length === 0) {
      toast.info(t("bud.toast.noEmpty"));
      return;
    }
    await run(
      async () => {
        for (const budget of targets) {
          await apiClient.post("/budgets", {
            categoryId: budget.categoryId,
            limitAmount: String(budget.suggestedLimit),
            month: selectedMonth
          });
        }
      },
      {
        success: t("bud.toast.filled", { count: targets.length }),
        error: t("bud.toast.fillError"),
        onSuccess: refresh
      }
    );
  }

  return (
    <Card className="budget-panel min-w-0">
      <CardHeader className="budget-heading flex flex-col flex-wrap gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="flex items-center gap-1.5">
          {t("bud.title")}
          <InfoHint text="tip.bud.title" />
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {/* Create a category without leaving the budgets screen — limits are
              set per category, so this is where users notice one is missing. */}
          <Dialog open={categoryOpen} onOpenChange={setCategoryOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <Plus className="size-4" />
                {t("bud.newCategory")}
              </Button>
            </DialogTrigger>
            <CategoryDialog
              title={t("cat.new", { title: t("cat.expense") })}
              defaultKind="EXPENSE"
              onSubmit={submitCategory}
            />
          </Dialog>
          <Button
            variant="outline"
            size="sm"
            onClick={fillSuggestedLimits}
            title={t("bud.suggestTitle")}
          >
            <History className="size-4" />
            {t("bud.suggest")}
          </Button>
          {!month && <BudgetMonthPicker month={selectedMonth} onChange={setOwnMonth} />}
        </div>
      </CardHeader>
      <CardContent>
        <div className="budget-table hidden md:block">
          <Table className="table-fixed [overflow-wrap:anywhere]">
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.category")}</TableHead>
                <TableHead className="w-[22%]">{t("bud.progress")}</TableHead>
                <TableHead className="w-[19%] text-right">{t("bud.spent")}</TableHead>
                <TableHead className="w-[16rem]">{t("bud.limit")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageData.budgets.map((budget) => (
                <TableRow
                  key={budget.categoryId}
                  className={budget.isExceeded ? "bg-destructive/5" : undefined}
                >
                  <TableCell className="font-medium">
                    <Link
                      href={ledgerLink(budget.categoryId)}
                      className="inline-flex items-center gap-2 hover:text-primary hover:underline"
                      title={t("acc.showTransactions", { name: budget.category })}
                    >
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: budget.color }}
                      />
                      {budget.category}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <BudgetProgress
                      label={budget.category}
                      limit={effectiveLimit(budget.limitAmount, budget.rolloverAmount)}
                      spent={budget.spent}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    {paymentCurrency(budget.spent, pageData.currency)}
                    {budget.rolloverAmount > 0 ? (
                      <span className="block text-xs text-muted-foreground">
                        {t("bud.limitWithRollover", {
                          total: paymentCurrency(
                            effectiveLimit(budget.limitAmount, budget.rolloverAmount),
                            pageData.currency
                          ),
                          roll: paymentCurrency(budget.rolloverAmount, pageData.currency)
                        })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <BudgetForm
                      daysLeft={daysLeft}
                      budget={budget}
                      currency={pageData.currency}
                      onSave={saveLimit}
                      onReset={() => resetBudget(budget)}
                      onToggleRollover={(limitAmount) => toggleRollover({ ...budget, limitAmount })}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="budget-cards grid divide-y [overflow-wrap:anywhere] md:hidden">
          {pageData.budgets.map((budget) => (
            <div key={budget.categoryId} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <Link
                  href={ledgerLink(budget.categoryId)}
                  className="inline-flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere] hover:text-primary hover:underline"
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: budget.color }}
                  />
                  {budget.category}
                </Link>
                <span
                  className={cn("num text-sm font-medium", budget.isExceeded && "text-destructive")}
                >
                  <span className="text-xs font-normal text-muted-foreground">
                    {t("bud.spent")}{" "}
                  </span>
                  {paymentCurrency(budget.spent, pageData.currency)}
                </span>
              </div>
              <div className="mt-2">
                <BudgetProgress
                  label={budget.category}
                  limit={effectiveLimit(budget.limitAmount, budget.rolloverAmount)}
                  spent={budget.spent}
                />
                {budget.rolloverAmount > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("bud.limitWithRollover", {
                      total: paymentCurrency(
                        effectiveLimit(budget.limitAmount, budget.rolloverAmount),
                        pageData.currency
                      ),
                      roll: paymentCurrency(budget.rolloverAmount, pageData.currency)
                    })}
                  </p>
                )}
              </div>
              <div className="mt-3">
                <BudgetForm
                  daysLeft={daysLeft}
                  budget={budget}
                  currency={pageData.currency}
                  onSave={saveLimit}
                  onReset={() => resetBudget(budget)}
                  onToggleRollover={(limitAmount) => toggleRollover({ ...budget, limitAmount })}
                />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function BudgetForm({
  daysLeft,
  budget,
  currency,
  onSave,
  onReset,
  onToggleRollover
}: {
  daysLeft: number;
  budget: BudgetsPageData["budgets"][number];
  currency: string;
  onSave: (categoryId: string, limit: number) => void;
  onReset: () => void;
  onToggleRollover?: (limitAmount: number) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(budget.limitAmount ? String(budget.limitAmount) : "");
  // Re-sync when the saved value changes (month switch / reload).
  const [synced, setSynced] = useState(budget.limitAmount);
  if (synced !== budget.limitAmount) {
    setSynced(budget.limitAmount);
    setValue(budget.limitAmount ? String(budget.limitAmount) : "");
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Под полем — сколько осталось, уже посчитанное: лимит (как набран сейчас)
  // плюс перенос минус потрачено. «По средним» — только пока лимита нет:
  // тогда остатка нет, а подсказка помогает его задать.
  const typed = Number(String(value).replace(",", ".").replace(/\s/g, ""));
  const hasLimit = Number.isFinite(typed) && typed > 0;
  const left = hasLimit
    ? roundMoney(effectiveLimit(typed, budget.rolloverAmount) - budget.spent)
    : null;
  const showSuggestion = !hasLimit && budget.suggestedLimit > 0;

  function commit(next: string) {
    const num = Number(next || 0);
    if (num === budget.limitAmount) return; // no change
    onSave(budget.categoryId, num);
  }

  function handleChange(next: string) {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(next), 700); // debounce auto-save
  }

  function applySuggestion() {
    if (timer.current) clearTimeout(timer.current);
    setValue(String(budget.suggestedLimit));
    onSave(budget.categoryId, budget.suggestedLimit);
  }

  return (
    <div className="space-y-1">
      <div className="limit-editor flex items-center gap-1.5">
        <AmountInput
          name="limitAmount"
          aria-label={t("bud.limit") + " · " + budget.category}
          min="0"
          step="0.01"
          value={value}
          placeholder={t("bud.noLimit")}
          onValueChange={handleChange}
          onBlur={() => {
            if (timer.current) clearTimeout(timer.current);
            commit(value);
          }}
          className="num h-11 min-w-0 flex-1 pl-2 pr-9 text-sm md:h-9"
        />
        {onToggleRollover ? (
          // Carrying the remainder over is a switch, not a sentence — it used
          // to take a whole line under the field on every row that had a limit.
          // It stands on every row, limit or not: appearing only on some rows
          // made the column jump about, and the switch is easier to find in a
          // place it always occupies. Without a limit there is no remainder to
          // carry, so it waits rather than pretends.
          <Button
            type="button"
            size="icon"
            variant={budget.rollover ? "default" : "outline"}
            disabled={!hasLimit}
            className={cn(
              "size-11 shrink-0 md:size-9 transition-all duration-200",
              budget.rollover && "shadow-sm ring-2 ring-primary/30",
              !hasLimit && "opacity-40"
            )}
            aria-pressed={budget.rollover}
            aria-label={t("bud.rolloverLabel")}
            title={
              hasLimit
                ? `${t("bud.rolloverLabel")} — ${t("bud.rolloverTitle")}`
                : t("bud.rolloverNeedsLimit")
            }
            onClick={() => onToggleRollover(typed)}
          >
            <Repeat
              className={cn(
                "size-4 transition-transform duration-300",
                budget.rollover && "rotate-180"
              )}
            />
          </Button>
        ) : null}
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="size-11 shrink-0 md:size-9"
          aria-label={t("bud.resetLimit")}
          title={t("bud.resetLimit")}
          onClick={onReset}
        >
          <X className="size-4" />
        </Button>
      </div>
      {left !== null ? (
        <p
          className={cn(
            "text-sm font-medium tabular-nums [overflow-wrap:anywhere]",
            left < 0 ? "text-destructive" : "text-foreground"
          )}
          data-testid="limit-left"
        >
          {left < 0
            ? t("bud.overBy", { amount: paymentCurrency(-left, currency) })
            : t("bud.leftAmount", { amount: paymentCurrency(left, currency) })}
          {daysLeft > 0 && left > 0 && (
            <span className="block text-xs font-normal text-muted-foreground" data-testid="limit-daily">
              {t("bud.tile.perDay")} · {paymentCurrency(Math.floor(Math.round(left * 100) / daysLeft) / 100, currency)}
            </span>
          )}
        </p>
      ) : showSuggestion ? (
        <button
          type="button"
          onClick={applySuggestion}
          className="py-2 text-xs text-primary hover:underline"
          title={t("bud.bySuggestTitle")}
        >
          {t("bud.bySuggest", { amount: paymentCurrency(budget.suggestedLimit, currency) })}
        </button>
      ) : null}
    </div>
  );
}
