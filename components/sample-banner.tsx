"use client";

// Плашка «Это пример».
//
// Пример живёт в своём профиле — чтобы осмотреться, не смешивая выдуманные
// суммы со своими. Плашка говорит, где человек сейчас, и возвращает к своим
// данным одной кнопкой: иначе легко забыть, что смотришь не на своё, и начать
// записывать настоящие траты в выдуманный учёт.

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { apiClient } from "@/lib/api/client";
import { useI18n } from "@/lib/i18n/context";
import { SAMPLE_PROFILE_ID, type ProfileList } from "@/types/profiles";

const EMPTY: ProfileList = { profiles: [], activeProfileId: "" };

export function SampleBanner() {
  const { t } = useI18n();
  const { data } = useApiPageData(EMPTY, "/profiles");
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);

  if (data.activeProfileId !== SAMPLE_PROFILE_ID) return null;

  async function leave(remove: boolean) {
    setBusy(true);
    try {
      await apiClient.post("/sample/leave", { remove: remove ? "true" : "false" });
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  }

  return (
    <div
      className="mb-1 md:mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-1.5"
      data-testid="sample-banner"
    >
      <p className="text-sm sm:min-w-48 sm:flex-1">
        <span className="hidden font-medium sm:inline">{t("sample.title")}</span>
        <button type="button" className="inline-flex min-h-10 items-center gap-1 font-medium text-primary sm:hidden" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t("sample.title")}
          <ChevronDown aria-hidden className={expanded ? "size-4 rotate-180" : "size-4"} />
        </button>{" "}
        <span className={expanded ? "block text-muted-foreground sm:inline" : "hidden text-muted-foreground sm:inline"}>{t("sample.desc")}</span>
      </p>
      <div className="flex flex-wrap gap-1">
        <Button type="button" size="sm" className="min-h-10" disabled={busy} onClick={() => void leave(false)}>
          {t("sample.back")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={expanded ? "min-h-10" : "min-h-10 max-sm:hidden"}
          disabled={busy}
          onClick={() => void leave(true)}
        >
          {t("sample.remove")}
        </Button>
      </div>
    </div>
  );
}
