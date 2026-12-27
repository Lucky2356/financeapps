"use client";

import { Trash2, Wand2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { apiClient } from "@/lib/api/client";
import type { RulesPageData } from "@/lib/data";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDataVersion } from "@/hooks/use-data-version";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";

// Categorization rules live in the local profile state (desktop) or the Rule
// table (web) — both behind the /rules endpoint, so the UI is identical.
export function RulesManager() {
  const dataVersion = useDataVersion();
  const { t } = useI18n();
  const [data, setData] = useState<RulesPageData | null>(null);
  const [match, setMatch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const next = await apiClient.get("/rules");
      setData(next);
      setCategoryId((current) => current || next.categories[0]?.id || "");
    } catch {
      // /rules is desktop-only; ignore where unavailable.
    }
  }

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get("/rules")
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setCategoryId((current) => current || next.categories[0]?.id || "");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Книга меняется и без нашего участия: её приносит синхронизация с другого
    // устройства. Без этой зависимости раздел остаётся с числами, прочитанными
    // при открытии, — и спорит с соседним экраном, читающим ту же книгу.
  }, [dataVersion]);

  async function addRule() {
    if (!match.trim() || !categoryId) {
      toast.error(t("rule.err.required"));
      return;
    }
    setSaving(true);
    try {
      await apiClient.post("/rules", { match: match.trim(), categoryId });
      setMatch("");
      toast.success(t("rule.toast.added"));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("rule.err.add"));
    } finally {
      setSaving(false);
    }
  }

  async function removeRule(id: string) {
    try {
      await apiClient.delete(`/rules?id=${encodeURIComponent(id)}`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("rule.err.remove"));
    }
  }

  if (!data) return null;

  const categoryLabel = (id: string) => data.categories.find((c) => c.id === id)?.label ?? "—";

  return (
    <Card className="category-rules">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wand2 className="size-4" />
          {t("rule.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("rule.intro")}</p>
        <div className="rule-fields grid gap-3 items-end">
          <div className="min-w-0 space-y-2">
            <Label>{t("rule.containsText")}</Label>
            <Input
              value={match}
              onChange={(event) => setMatch(event.target.value)}
              placeholder={t("rule.placeholder")}
            />
          </div>
          <div className="min-w-0 space-y-2">
            <Label>{t("common.category")}</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger className="min-w-0 [&>span]:truncate" aria-label={t("common.category")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {data.categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" onClick={() => void addRule()} disabled={saving}>
            {t("common.add")}
          </Button>
        </div>

        {data.rules.length > 0 ? (
          <ul className="divide-y rounded-md border">
            {data.rules.map((rule) => (
              <li
                key={rule.id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate">
                  «{rule.match}» →{" "}
                  <span className="font-medium">{categoryLabel(rule.categoryId)}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("rule.deleteAria")}
                  onClick={() => void removeRule(rule.id)}
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("rule.empty")}</p>
        )}
      </CardContent>
    </Card>
  );
}
