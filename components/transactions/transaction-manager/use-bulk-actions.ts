"use client";

import { useState } from "react";
import { toast } from "sonner";

import type { useConfirm } from "@/components/ui/confirm-dialog";
import type { useAiSettings } from "@/hooks/use-ai-settings";
import type { AiProvider } from "@/lib/ai/models";
import { apiClient } from "@/lib/api/client";
import { matchRule } from "@/lib/categorization-rules";
import type { TransactionsPageData } from "@/lib/data";
import type { useI18n } from "@/lib/i18n/context";

import type { TransactionRow } from "@/components/transactions/transaction-manager/helpers";

function changeFor(row: TransactionRow, categoryId: string) {
  return { id: row.id, from: row.category.id, description: row.description, categoryId };
}

/** Действия над отмеченными строками: категория, правила, ИИ, удаление. */
export function useBulkActions({
  pageData,
  visibleTransactions,
  selectedIds,
  clearSelection,
  confirm,
  aiSettings,
  t,
  locale,
  refresh
}: {
  pageData: TransactionsPageData;
  visibleTransactions: TransactionRow[];
  selectedIds: Set<string>;
  clearSelection: () => void;
  confirm: ReturnType<typeof useConfirm>;
  aiSettings: ReturnType<typeof useAiSettings>;
  t: ReturnType<typeof useI18n>["t"];
  locale: ReturnType<typeof useI18n>["locale"];
  refresh: () => Promise<void>;
}) {
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkPending, setBulkPending] = useState(false);

  async function bulkDelete() {
    if (selectedIds.size === 0) return;
    const selected = [...selectedIds];
    const query = new URLSearchParams();
    for (const id of selected) query.append("id", id);
    setBulkPending(true);
    try {
      const confirmed = await apiClient.get(`/transactions/deletion?${query}`);
      if (!confirmed.length) {
        toast.error(t("tx.bulk.changed"));
        return;
      }
      const ok = await confirm({
        title: t("tx.bulk.deleteTitle"),
        description: t("tx.bulk.deleteDesc", { count: confirmed.length }),
        destructive: true,
        confirmLabel: t("common.delete")
      });
      if (!ok) return;
      const { removed } = await apiClient.post("/transactions/delete", { selected, confirmed });
      clearSelection();
      toast.success(t("tx.bulk.deleted", { count: removed }));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("tx.toast.saveError"));
    } finally {
      setBulkPending(false);
    }
  }

  async function categorize(byRule: boolean) {
    const changes = visibleTransactions.flatMap((row) => {
      if (!selectedIds.has(row.id)) return [];
      const categoryId = byRule
        ? row.description && matchRule(row.description, pageData.rules)
        : bulkCategory;
      return categoryId ? [changeFor(row, categoryId)] : [];
    });
    setBulkPending(true);
    try {
      const { applied, skipped } = await apiClient.post("/transactions/categories", { changes });
      clearSelection();
      if (!byRule) setBulkCategory("");
      toast.success(
        byRule
          ? t("tx.bulk.rulesApplied", { count: applied })
          : t("tx.bulk.categorized", { applied, skipped })
      );
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("tx.toast.saveError"));
    } finally {
      setBulkPending(false);
    }
  }

  async function bulkCategorize() {
    if (bulkCategory) await categorize(false);
  }

  async function bulkApplyRules() {
    if (!pageData.rules.length) {
      toast.info(t("tx.bulk.noRules"));
      return;
    }
    await categorize(true);
  }

  // AI batch categorization over the selected rows: asks the model for a category
  // per selected transaction and applies only the confident, valid suggestions.
  async function bulkAiCategorize() {
    const targets = visibleTransactions.filter((tx) => selectedIds.has(tx.id));
    if (targets.length === 0) return;

    // Descriptions leave the device verbatim, and a description is where the
    // counterparty's name lives — "5к, Ларисе" goes as it is written. The
    // insight features send an aggregate instead (averages, savings rate, top
    // categories) and need no such warning; this one does, and it names the
    // provider rather than saying "the AI".
    const confirmed = await confirm({
      title: t("tx.bulk.aiConfirm.title"),
      description: t("tx.bulk.aiConfirm.desc", {
        count: targets.length,
        provider: aiSettings?.aiProvider || "anthropic"
      }),
      confirmLabel: t("tx.bulk.aiConfirm.ok")
    });
    if (!confirmed) return;

    const items = targets.map((tx) => ({
      id: tx.id,
      description: tx.description ?? "",
      type: tx.type
    }));
    const categories = pageData.categories.map((c) => ({
      id: c.id,
      label: c.label,
      kind: c.kind
    }));

    setBulkPending(true);
    try {
      const apiKey = aiSettings?.aiApiKey ?? "";
      if (!apiKey) {
        toast.error(t("ai.err.noKey"));
        return;
      }
      const { requestBatchCategorization } = await import("@/services/ai/AiAssistantService");
      const suggestions = await requestBatchCategorization({
        items,
        categories,
        locale: locale === "en" ? "en" : "ru",
        apiKey,
        model: aiSettings?.aiModel || undefined,
        provider: (aiSettings?.aiProvider as AiProvider) || undefined,
        effort: aiSettings?.aiEffort || undefined
      });

      const byId = new Map(targets.map((tx) => [tx.id, tx]));
      const changes = suggestions.flatMap((s) => {
        const tx = byId.get(s.id);
        return tx ? [changeFor(tx, s.categoryId)] : [];
      });
      const { applied } = await apiClient.post("/transactions/categories", { changes });
      clearSelection();
      toast.success(t("tx.bulk.aiCategorized", { applied }));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("aiq.err.failed"));
    } finally {
      setBulkPending(false);
    }
  }

  return {
    bulkCategory,
    setBulkCategory,
    bulkPending,
    bulkDelete,
    bulkCategorize,
    bulkApplyRules,
    bulkAiCategorize
  };
}
