"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Edit2,
  Landmark,
  PiggyBank,
  Plus,
  Power,
  Trash2
} from "lucide-react";
import type { FormEvent } from "react";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { AmountInput } from "@/components/ui/amount-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/ui/field-label";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { CategoryIcon } from "@/components/category-icon";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import type { RecurringTransactionsPageData } from "@/lib/data";
import { formatCurrency, formatDate, formatInputDate, paymentCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { InfoHint } from "@/components/info-hint";

type Template = RecurringTransactionsPageData["recurringTransactions"][number];

// The raw amount belongs to its account. Archived accounts aren't offered in
// the account list, so use the converted amount for those rows.
function templateMoney(item: Template, currency: string | undefined, base: string) {
  return paymentCurrency(
    currency ? item.amount : (item.baseAmount ?? item.amount),
    currency ?? base
  );
}

const FREQUENCY_VALUES = ["WEEKLY", "MONTHLY", "YEARLY"] as const;

export function RecurringManager({ data }: { data: RecurringTransactionsPageData }) {
  const router = useRouter();
  const { t } = useI18n();
  const { data: pageData, reload } = useApiPageData(data, "/recurring");
  const { run } = useApiMutation();
  const confirm = useConfirm();
  const [addOpen, setAddOpen] = useState(false);
  const [editingRecurring, setEditingRecurring] = useState<
    RecurringTransactionsPageData["recurringTransactions"][number] | null
  >(null);

  const currencies = useMemo(
    () => new Map(pageData.accounts.map((account) => [account.id, account.currency])),
    [pageData.accounts]
  );
  const icons = useMemo(
    () => new Map(pageData.categories.map((category) => [category.id, category.icon])),
    [pageData.categories]
  );
  const hasTemplates = pageData.recurringTransactions.length > 0;
  const hasSchedule = pageData.summary.activeCount > 0 || pageData.interestAccruals.length > 0;
  const hasAccounts = pageData.accounts.length > 0;
  async function refresh() {
    await reload();
    router.refresh();
  }

  async function submitTemplate(event: FormEvent<HTMLFormElement>, method: "POST" | "PUT") {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());

    await run(
      () =>
        method === "POST"
          ? apiClient.post("/recurring", payload)
          : apiClient.put("/recurring", payload),
      {
        success: method === "POST" ? t("rec.toast.created") : t("rec.toast.updated"),
        error: t("rec.toast.saveError"),
        onSuccess: async () => {
          if (method === "POST") setAddOpen(false);
          else setEditingRecurring(null);
          await refresh();
        }
      }
    );
  }

  async function removeTemplate(id: string) {
    // A template is a standing instruction, not a single record: deleting one
    // silently stops future postings, so it asks first and says which one.
    const template = pageData.recurringTransactions.find((item) => item.id === id);
    const ok = await confirm({
      title: t("rec.delete.title"),
      description: t("rec.delete.desc", {
        name: template?.description?.trim() || (template?.category.label ?? ""),
        amount: template
          ? templateMoney(template, currencies.get(template.account.id), pageData.currency)
          : ""
      }),
      destructive: true,
      confirmLabel: t("common.delete")
    });
    if (!ok) return;
    await run(() => apiClient.delete(`/recurring?id=${encodeURIComponent(id)}`), {
      success: t("rec.toast.deleted"),
      error: t("rec.toast.deleteError"),
      onSuccess: refresh
    });
  }

  async function materializeTemplate(id: string) {
    await run(() => apiClient.post("/recurring/materialize", { id }), {
      error: t("rec.toast.materializeError"),
      onSuccess: async (result) => {
        toast.success(
          result.created > 0
            ? t("rec.toast.materialized", { count: result.created })
            : t("rec.toast.noneDue")
        );
        await refresh();
      }
    });
  }

  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      {hasSchedule && <MonthlyPlan summary={pageData.summary} currency={pageData.currency} />}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-1.5">
            {t("rec.title")}
            <InfoHint text="tip.rec.title" />
          </CardTitle>
          {!hasAccounts ? (
            <Button asChild>
              <Link href="/accounts">
                <Plus className="size-4" />
                {t("rec.addAccount")}
              </Link>
            </Button>
          ) : (
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="size-4" />
                  {t("rec.add")}
                </Button>
              </DialogTrigger>
              <RecurringDialog
                title={t("rec.new")}
                description={t("rec.new.desc")}
                data={pageData}
                onSubmit={(event) => submitTemplate(event, "POST")}
              />
            </Dialog>
          )}
        </CardHeader>
        <CardContent>
          {!hasTemplates ? (
            <EmptyState
              icon={CalendarClock}
              title={t(hasSchedule ? "rec.noTemplates" : "rec.empty.title")}
              description={t(hasAccounts ? "rec.start" : "rec.startAccount")}
            />
          ) : (
            <ul className="divide-y border-t">
              {pageData.recurringTransactions.map((item) => {
                const currency = currencies.get(item.account.id);
                return (
                  <li
                    key={item.id}
                    className="grid items-center gap-x-4 gap-y-2 py-3 last:pb-0 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted"
                        aria-hidden
                      >
                        <CategoryIcon name={icons.get(item.category.id)} className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-sm font-semibold">
                          <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: item.category.color }}
                          />
                          {item.category.label}
                        </p>
                        {item.description && (
                          <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-sm sm:col-start-1 sm:row-start-2 xl:col-auto xl:row-auto">
                      <p className="font-medium">{formatDate(item.nextDate)}</p>
                      <p className="text-xs text-muted-foreground">
                        {t(`recFreq.${item.frequency}`)} · {item.account.label}
                      </p>
                    </div>
                    <div className="sm:col-start-2 sm:row-start-1 sm:text-right xl:col-auto xl:row-auto">
                      <p
                        className={
                          item.type === "INCOME"
                            ? "num font-semibold text-success"
                            : "num font-semibold"
                        }
                      >
                        {item.type === "INCOME" ? "+" : "−"}
                        {templateMoney(item, currency, pageData.currency)}
                      </p>
                      {currency &&
                        currency !== pageData.currency &&
                        item.baseAmount !== undefined && (
                          <p className="text-xs tabular-nums text-muted-foreground">
                            ≈ {formatCurrency(item.baseAmount, pageData.currency)}
                          </p>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end xl:contents">
                      <div className="xl:text-center">
                        <StatusBadge item={item} />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Button
                          type="button"
                          className="max-sm:size-11"
                          variant={item.isDue ? "secondary" : "ghost"}
                          size="icon"
                          title={t("rec.materializeAria")}
                          aria-label={t("rec.materializeAria")}
                          disabled={!item.isActive || !item.isDue}
                          onClick={() => void materializeTemplate(item.id)}
                        >
                          <CheckCircle2 />
                        </Button>
                        <Button
                          type="button"
                          className="max-sm:size-11"
                          variant="ghost"
                          size="icon"
                          title={t("rec.editAria")}
                          aria-label={t("rec.editAria")}
                          onClick={() => setEditingRecurring(item)}
                        >
                          <Edit2 />
                        </Button>
                        <Button
                          type="button"
                          className="max-sm:size-11"
                          variant="ghost"
                          size="icon"
                          title={t("rec.deleteAria")}
                          aria-label={t("rec.deleteAria")}
                          onClick={() => void removeTemplate(item.id)}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Single controlled dialog for editing any template */}
      <Dialog
        open={editingRecurring !== null}
        onOpenChange={(open) => {
          if (!open) setEditingRecurring(null);
        }}
      >
        {editingRecurring && (
          <RecurringDialog
            title={t("rec.edit")}
            description={t("rec.edit.desc")}
            data={pageData}
            recurring={editingRecurring}
            onSubmit={(event) => submitTemplate(event, "PUT")}
          />
        )}
      </Dialog>

      {/* Debts are obligations with a date, so they show up here automatically.
          They are edited on the debts page — this list is read-only on purpose. */}
      {(pageData.debtPayments ?? []).length > 0 ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>{t("rec.debts.title")}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">{t("rec.debts.desc")}</p>
            </div>
            <Button variant="outline" asChild>
              <Link href="/debts">
                <Landmark className="size-4" />
                {t("rec.debts.manage")}
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="divide-y">
            {pageData.debtPayments.map((payment) => (
              <div
                key={payment.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="font-medium">{payment.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(payment.dueDate)} · {t("recFreq.MONTHLY")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    className={payment.autoPay ? "border-success/30 text-success" : ""}
                  >
                    {payment.autoPay ? t("rec.debts.auto") : t("rec.debts.manual")}
                  </Badge>
                  {payment.isDue ? (
                    <Badge className="border-warning/30 bg-warning/15 text-warning">
                      {t("rec.status.due")}
                    </Badge>
                  ) : payment.daysUntilNext <= 7 ? (
                    <Badge className="border-info/30 bg-info/12 text-info">
                      {t("rec.status.soon")}
                    </Badge>
                  ) : (
                    <Badge variant="outline">{t("rec.status.scheduled")}</Badge>
                  )}
                  <p className="font-semibold">
                    -{formatCurrency(payment.amount, pageData.currency)}
                  </p>
                  {/* The row itself says where it is changed. The card's header
                      has always carried a link to the debts page, but nothing
                      tied it to the payment in front of you: the list looks
                      exactly like the editable one above it, so the reasonable
                      conclusion was that these simply cannot be edited. */}
                  <Button variant="ghost" size="sm" asChild>
                    <Link href="/debts" title={t("rec.debts.editHint")}>
                      <Edit2 className="size-4" />
                      {t("common.edit")}
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* The mirror image of debts: a savings account with a rate credits money
          on known dates. Read-only here — the rate is set on the accounts page. */}
      {(pageData.interestAccruals ?? []).length > 0 ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>{t("rec.interest.title")}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">{t("rec.interest.desc")}</p>
              <p className="mt-1 text-sm font-medium">
                {t("rec.interest.year", {
                  total: formatCurrency(
                    pageData.interestAccruals.reduce((sum, item) => sum + item.amount, 0),
                    pageData.currency
                  )
                })}
              </p>
            </div>
            <Button variant="outline" asChild>
              <Link href="/accounts">
                <PiggyBank className="size-4" />
                {t("rec.interest.manage")}
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="divide-y">
            {/* Only the next few accruals: the full year would be a wall of rows. */}
            {pageData.interestAccruals.slice(0, 6).map((accrual) => (
              <div
                key={`${accrual.accountId}-${accrual.date}`}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="font-medium">{accrual.accountName}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(accrual.date)} ·{" "}
                    {t("rec.interest.on", {
                      balance: formatCurrency(accrual.onBalance, pageData.currency)
                    })}
                  </p>
                </div>
                <p className="font-semibold text-success">
                  +{formatCurrency(accrual.amount, pageData.currency)}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function MonthlyPlan({
  summary,
  currency
}: Pick<RecurringTransactionsPageData, "summary" | "currency">) {
  const { t } = useI18n();
  const income = summary.monthlyPlannedIncome;
  const expense = summary.monthlyPlannedExpense;
  const net = income - expense;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          {t("rec.monthly")} <InfoHint text="tip.rec.load.title" />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:block">
            <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <ArrowDownLeft className="size-4 text-success" />
              {t("plan.income")}
            </dt>
            <dd className="num text-lg font-semibold text-success sm:mt-1 sm:text-xl">
              {formatCurrency(income, currency)}
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:block">
            <dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <ArrowUpRight className="size-4 text-destructive" />
              {t("plan.expense")}
            </dt>
            <dd className="num text-lg font-semibold sm:mt-1 sm:text-xl">
              {formatCurrency(expense, currency)}
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:block sm:border-l sm:pl-4">
            <dt className="text-sm text-muted-foreground">{t("rec.difference")}</dt>
            <dd
              className={`num text-lg font-semibold sm:mt-1 sm:text-xl ${net < 0 ? "text-destructive" : "text-primary"}`}
            >
              {formatCurrency(net, currency)}
            </dd>
          </div>
        </dl>
        {summary.activeCount > 0 && (
          <dl className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <dt className="text-muted-foreground">{t("rec.activeItems")}</dt>
              <dd className="font-semibold">{summary.activeCount}</dd>
            </div>
            {summary.dueCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-warning">
                <dt>{t("rec.dueItems")}</dt>
                <dd className="font-semibold">{summary.dueCount}</dd>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <dt className="flex items-center gap-1 text-muted-foreground">
                {t("rec.nextWeekLabel")}
                <InfoHint text="rec.nextWeekHint" />
              </dt>
              <dd className="font-semibold tabular-nums">
                {formatCurrency(summary.nextSevenDaysAmount, currency)}
              </dd>
            </div>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function StatusBadge({
  item
}: {
  item: RecurringTransactionsPageData["recurringTransactions"][number];
}) {
  const { t } = useI18n();
  if (!item.isActive) {
    return (
      <Badge variant="outline" className="gap-1">
        <Power className="size-3" />
        {t("rec.status.off")}
      </Badge>
    );
  }

  if (item.isDue) {
    return (
      <Badge className="border-warning/30 bg-warning/15 text-warning">{t("rec.status.due")}</Badge>
    );
  }

  if (item.daysUntilNext <= 7) {
    return <Badge className="border-info/30 bg-info/12 text-info">{t("rec.status.soon")}</Badge>;
  }

  return <Badge variant="outline">{t("rec.status.scheduled")}</Badge>;
}

function RecurringDialog({
  title,
  description,
  data,
  recurring,
  onSubmit
}: {
  title: string;
  description: string;
  data: RecurringTransactionsPageData;
  recurring?: RecurringTransactionsPageData["recurringTransactions"][number];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const { t } = useI18n();
  const initialType = recurring?.type ?? "EXPENSE";
  const [selectedType, setSelectedType] = useState(initialType);
  const matchingCategories = data.categories.filter((category) => category.kind === selectedType);
  // Keep the original account/category selectable while pausing old templates.
  if (
    recurring &&
    recurring.type === selectedType &&
    !matchingCategories.some((item) => item.id === recurring.category.id)
  ) {
    matchingCategories.push({ ...recurring.category, kind: selectedType });
  }
  const [categoryId, setCategoryId] = useState(
    recurring?.category.id ?? matchingCategories[0]?.id ?? ""
  );
  const effectiveCategoryId = matchingCategories.some((category) => category.id === categoryId)
    ? categoryId
    : (matchingCategories[0]?.id ?? "");
  const initialAccount = recurring?.account.id ?? data.accounts[0]?.id;
  const [accountId, setAccountId] = useState(initialAccount);
  const [frequency, setFrequency] = useState<string>(recurring?.frequency ?? "MONTHLY");
  const currencyOf = (id: string | undefined) =>
    data.accounts.find((account) => account.id === id)?.currency;
  const currency = currencyOf(accountId);
  const initialCurrency = currencyOf(initialAccount);
  // A monthly budget in the base currency is not an amount in USD or EUR.
  // Keep a separate draft per currency so switching accounts never relabels it.
  const budgetHint =
    currency === data.currency && frequency === "MONTHLY" && selectedType === "EXPENSE"
      ? data.budgetHints?.find((item) => item.categoryId === effectiveCategoryId)?.amount
      : undefined;
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    recurring ? { [initialCurrency ?? "archived"]: String(recurring.amount) } : {}
  );
  const draft = drafts[currency ?? "archived"];
  const amount = draft ?? (currency === initialCurrency ? budgetHint?.toString() : undefined) ?? "";

  function changeType(value: "INCOME" | "EXPENSE") {
    const nextCategories = data.categories.filter((category) => category.kind === value);
    const nextCategoryId = nextCategories[0]?.id ?? "";
    setSelectedType(value);
    setCategoryId(nextCategoryId);
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <form onSubmit={onSubmit} className="grid gap-4">
        {recurring && (
          <>
            <input type="hidden" name="id" value={recurring.id} />
            <input type="hidden" name="expectedUpdatedAt" value={recurring.updatedAt ?? ""} />
          </>
        )}
        <input type="hidden" name="isActive" value="false" />
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 [&>div]:min-w-0">
          <div className="space-y-2">
            <Label htmlFor="rec-amount">
              {t("common.amount")}
              {currency && ` · ${currency}`}
            </Label>
            <AmountInput
              id="rec-amount"
              name="amount"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={amount}
              onValueChange={(next) =>
                setDrafts((previous) => ({ ...previous, [currency ?? "archived"]: next }))
              }
              required
            />
            {currency !== initialCurrency && !amount ? (
              <p className="text-xs text-muted-foreground">{t("rec.changeCurrency")}</p>
            ) : null}
            {budgetHint !== undefined && draft === undefined && currency === initialCurrency ? (
              <p className="text-xs text-muted-foreground">
                {t("rec.dialog.fromBudget", {
                  amount: formatCurrency(budgetHint, data.currency)
                })}
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="rec-type">{t("tx.type")}</Label>
            <Select
              name="type"
              value={selectedType}
              onValueChange={(value) => changeType(value as "INCOME" | "EXPENSE")}
            >
              <SelectTrigger id="rec-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="EXPENSE">{t("tx.type.expense")}</SelectItem>
                <SelectItem value="INCOME">{t("tx.type.income")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rec-category">{t("common.category")}</Label>
            <Select
              name="categoryId"
              value={effectiveCategoryId || undefined}
              onValueChange={setCategoryId}
            >
              <SelectTrigger id="rec-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {matchingCategories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rec-account">{t("common.account")}</Label>
            <Select name="accountId" value={accountId} onValueChange={setAccountId}>
              <SelectTrigger id="rec-account">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {recurring && !initialCurrency && (
                  <SelectItem value={recurring.account.id}>{recurring.account.label}</SelectItem>
                )}
                {data.accounts.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.name} · {account.currency}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <FieldLabel htmlFor="rec-period" help={t("help.rec.period")}>
              {t("rec.dialog.period")}
            </FieldLabel>
            <Select name="frequency" value={frequency} onValueChange={setFrequency}>
              <SelectTrigger id="rec-period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FREQUENCY_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`recFreq.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <FieldLabel htmlFor="rec-date" help={t("help.rec.nextDate")}>
              {t("rec.dialog.nextDate")}
            </FieldLabel>
            <Input
              id="rec-date"
              name="nextDate"
              type="date"
              defaultValue={
                recurring ? formatInputDate(recurring.nextDate) : formatInputDate(new Date())
              }
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rec-trial">{t("rec.dialog.trial")}</Label>
            <Input
              id="rec-trial"
              name="trialEndsOn"
              type="date"
              defaultValue={
                (recurring as { trialEndsOn?: string | null } | null)?.trialEndsOn ?? ""
              }
            />
            <p className="text-xs text-muted-foreground">{t("rec.dialog.trialHint")}</p>
          </div>
          <label className="flex items-center gap-2 rounded-md border p-3 text-sm sm:col-span-2">
            <input
              name="isActive"
              type="checkbox"
              defaultChecked={recurring?.isActive ?? true}
              value="true"
              className="size-4"
            />
            {t("rec.dialog.active")}
          </label>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="rec-desc">{t("tx.col.description")}</Label>
            <Textarea
              id="rec-desc"
              name="description"
              defaultValue={recurring?.description ?? ""}
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="submit">{recurring ? t("common.save") : t("common.add")}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
