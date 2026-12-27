"use client";

import Link from "next/link";

import { Edit2, Lock, Plus, Tag, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { apiClient } from "@/lib/api/client";
import type { CategoriesPageData } from "@/lib/data";
import { useI18n } from "@/lib/i18n/context";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { CategoryDialog } from "@/components/categories/category-dialog";
import { CategoryIcon } from "@/components/category-icon";
import { EmptyState } from "@/components/empty-state";
import { InfoHint } from "@/components/info-hint";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@/components/ui/table";
import type { CategoryRow } from "@/types/finance";

export function CategoryManager({ data, rules }: { data: CategoriesPageData; rules?: React.ReactNode }) {
  const router = useRouter();
  const { t } = useI18n();
  const { data: pageData, reload } = useApiPageData(data, "/categories");
  const { run } = useApiMutation();
  const confirm = useConfirm();
  // Which "add" dialog is open (by kind), and which category is being edited
  const [addKind, setAddKind] = useState<"INCOME" | "EXPENSE" | null>(null);
  const [editingCategory, setEditingCategory] = useState<CategoryRow | null>(null);

  const incomeCategories = pageData.categories.filter((c) => c.kind === "INCOME");
  const expenseCategories = pageData.categories.filter((c) => c.kind === "EXPENSE");

  async function refresh() {
    await reload();
    router.refresh();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>, method: "POST" | "PUT") {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());

    await run(
      () =>
        method === "POST"
          ? apiClient.post("/categories", payload)
          : apiClient.put("/categories", payload),
      {
        success: method === "POST" ? t("cat.toast.added") : t("cat.toast.updated"),
        error: t("cat.toast.saveError"),
        onSuccess: async () => {
          if (method === "POST") setAddKind(null);
          else setEditingCategory(null);
          await refresh();
        }
      }
    );
  }

  async function handleDelete(id: string) {
    // Naming the category and its operation count matters here: deleting one
    // that is still in use is not the same decision as dropping an unused label.
    const category = pageData.categories.find((item) => item.id === id);
    const ok = await confirm({
      title: t("cat.delete.title"),
      description: category?.transactionCount
        ? t("cat.delete.descUsed", {
            name: category.name,
            count: String(category.transactionCount)
          })
        : t("cat.delete.desc", { name: category?.name ?? "" }),
      destructive: true,
      confirmLabel: t("common.delete")
    });
    if (!ok) return;
    await run(() => apiClient.delete(`/categories?id=${encodeURIComponent(id)}`), {
      success: t("cat.toast.deleted"),
      error: t("cat.toast.deleteError"),
      onSuccess: refresh
    });
  }

  return (
    // Two tables side by side need a wide window: at anything narrower the
    // right-hand card ran out of room and cut its own actions column off.
    <div className="category-layout">
      <div className="grid items-start gap-4" data-taller={
        expenseCategories.length >= incomeCategories.length + 4 ? "expense" :
        incomeCategories.length >= expenseCategories.length + 4 ? "income" : "neither"
      }>
        <CategoryColumn
          title={t("cat.income")}
          kind="INCOME"
          headerClass="text-green-700 dark:text-green-400"
          categories={incomeCategories}
          addOpen={addKind === "INCOME"}
          onAddOpenChange={(open) => setAddKind(open ? "INCOME" : null)}
          onEdit={setEditingCategory}
          onSubmit={handleSubmit}
          onDelete={handleDelete}
        />
        <CategoryColumn
          title={t("cat.expense")}
          kind="EXPENSE"
          headerClass="text-orange-700 dark:text-orange-400"
          categories={expenseCategories}
          addOpen={addKind === "EXPENSE"}
          onAddOpenChange={(open) => setAddKind(open ? "EXPENSE" : null)}
          onEdit={setEditingCategory}
          onSubmit={handleSubmit}
          onDelete={handleDelete}
        />

        {rules}
      </div>
      {/* Single controlled dialog for editing any category */}
      <Dialog
        open={editingCategory !== null}
        onOpenChange={(open) => {
          if (!open) setEditingCategory(null);
        }}
      >
        {editingCategory && (
          <CategoryDialog
            title={t("cat.edit")}
            category={editingCategory}
            defaultKind={editingCategory.kind}
            onSubmit={(event) => handleSubmit(event, "PUT")}
          />
        )}
      </Dialog>
    </div>
  );
}

function CategoryColumn({
  title,
  kind,
  headerClass,
  categories,
  addOpen,
  onAddOpenChange,
  onEdit,
  onSubmit,
  onDelete
}: {
  title: string;
  kind: "INCOME" | "EXPENSE";
  headerClass: string;
  categories: CategoryRow[];
  addOpen: boolean;
  onAddOpenChange: (open: boolean) => void;
  onEdit: (category: CategoryRow) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>, method: "POST" | "PUT") => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <Card className="category-panel min-w-0" data-testid={`category-column-${kind}`}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
        <CardTitle className={`flex items-center gap-1.5 ${headerClass}`}>
          {title}
          <InfoHint text={t("cat.hint")} />
        </CardTitle>
        <Dialog open={addOpen} onOpenChange={onAddOpenChange}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="size-4" />
              {t("common.add")}
            </Button>
          </DialogTrigger>
          <CategoryDialog
            title={t("cat.new", { title })}
            defaultKind={kind}
            onSubmit={(event) => onSubmit(event, "POST")}
          />
        </Dialog>
      </CardHeader>
      <CardContent>
        {categories.length === 0 ? (
          <EmptyState icon={Tag} title={t("cat.empty.title")} description={t("cat.empty.desc")} />
        ) : (
          <>
            {/* Desktop table */}
            <div className="category-table hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    {/* The marks used to be a column of their own, and
                        "Обязательная" is a wide word that cannot wrap: it alone
                        pushed the actions column past the edge of the card. */}
                    <TableHead>{t("common.category")}</TableHead>
                    <TableHead className="w-16 text-right">{t("common.transactions")}</TableHead>
                    <TableHead className="w-[4.5rem] text-right">{t("common.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {categories.map((category) => (
                    <CategoryTableRow
                      key={category.id}
                      category={category}
                      onEdit={onEdit}
                      onDelete={onDelete}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Mobile cards */}
            <div className="category-cards stagger grid gap-3 md:hidden">
              {categories.map((category) => (
                <CategoryCard
                  key={category.id}
                  category={category}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CategoryTableRow({
  category,
  onEdit,
  onDelete
}: {
  category: CategoryRow;
  onEdit: (category: CategoryRow) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  const canDelete = !category.isStandard && category.transactionCount === 0;

  return (
    <TableRow>
      <TableCell className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          {/* The colour was the only mark a category carried, so two spending
              categories of a similar shade looked alike everywhere. The chosen
              picture sits inside it. */}
          <span
            className="flex size-5 shrink-0 items-center justify-center rounded-full text-white"
            style={{ backgroundColor: category.color }}
          >
            <CategoryIcon name={category.icon} className="size-3" />
          </span>
          <span className="min-w-0 truncate font-medium" title={category.name}>
            {category.name}
          </span>
          {category.isStandard ? <StandardMark /> : null}
        </div>
        <DebtLinks category={category} />
        {category.isEssential || category.isSubscription ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {category.isEssential && (
              <Badge variant="secondary" className="text-[10px]">
                {t("cat.essential")}
              </Badge>
            )}
            {category.isSubscription && (
              <Badge variant="secondary" className="text-[10px]">
                {t("cat.subscription")}
              </Badge>
            )}
          </div>
        ) : null}
      </TableCell>
      <TableCell className="text-right">
        <Link className="num text-sm text-primary hover:underline" href={`/transactions?period=all&categoryId=${encodeURIComponent(category.id)}`}>{category.transactionCount} →</Link>
      </TableCell>
      <TableCell>
        <div className="flex justify-end gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            title={t("common.editAria")}
            aria-label={t("cat.edit")}
            onClick={() => onEdit(category)}
          >
            <Edit2 className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            disabled={!canDelete}
            title={
              canDelete
                ? t("common.delete")
                : category.isStandard
                  ? t("cat.standardLocked")
                  : t("cat.cantDelete", { count: category.transactionCount })
            }
            aria-label={t("cat.deleteAria")}
            onClick={() => canDelete && onDelete(category.id)}
          >
            <Trash2 className="size-4 text-destructive" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function CategoryCard({
  category,
  onEdit,
  onDelete
}: {
  category: CategoryRow;
  onEdit: (category: CategoryRow) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  const canDelete = !category.isStandard && category.transactionCount === 0;

  return (
    <div className="rounded-xl bg-muted/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 max-w-full items-center gap-2">
          <span
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-white"
            style={{ backgroundColor: category.color }}
          >
            <CategoryIcon name={category.icon} className="size-3.5" />
          </span>
          <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">{category.name}</p>
          {category.isStandard ? <StandardMark /> : null}
        </div>
        <Link className="inline-flex min-h-11 items-center text-sm text-primary hover:underline" href={`/transactions?period=all&categoryId=${encodeURIComponent(category.id)}`}>
          {t("cat.count", { count: category.transactionCount })} →
        </Link>
      </div>
      <DebtLinks category={category} />
      {(category.isEssential || category.isSubscription) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {category.isEssential && (
            <Badge variant="secondary" className="text-xs">
              {t("cat.essential")}
            </Badge>
          )}
          {category.isSubscription && (
            <Badge variant="secondary" className="text-xs">
              {t("cat.subscription")}
            </Badge>
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className="min-h-11 flex-[1_0_auto]" onClick={() => onEdit(category)}>
          <Edit2 className="size-4" />
          {t("common.edit")}
        </Button>
        {canDelete && (
          <Button variant="outline" size="sm" className="min-h-11 flex-[1_0_auto]"
            onClick={() => onDelete(category.id)}>
            <Trash2 className="size-4 text-destructive" />
            {t("common.delete")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Замочек у стандартной категории: её можно менять, но не удалить. */
function StandardMark() {
  const { t } = useI18n();
  return (
    <span
      className="inline-flex shrink-0 text-muted-foreground"
      title={t("cat.standardLocked")}
      data-testid="category-standard"
    >
      <Lock className="size-3.5" aria-hidden />
      <span className="sr-only">{t("cat.standard")}</span>
    </span>
  );
}

function DebtLinks({ category }: { category: CategoryRow }) {
  const { t } = useI18n();
  return category.paymentDebts?.map(debt => (
    <Link key={debt.id} className="block py-1 text-xs text-primary [overflow-wrap:anywhere] hover:underline"
      href={`/transactions?period=all&liabilityId=${encodeURIComponent(debt.id)}`}>
      {t("ux.payment")} · {debt.name} →
    </Link>
  )) ?? null;
}
