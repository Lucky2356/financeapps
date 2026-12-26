"use client";

import { ArrowRight, ChevronDown, Plus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { apiClient } from "@/lib/api/client";
import { AccountsQuickSetup } from "@/components/dashboard/accounts-quick-setup";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/context";
import { useDataVersion } from "@/hooks/use-data-version";
import { accountService, serverAccount } from "@/lib/vault/runtime";

const STORAGE_KEY = "setup-checklist-dismissed-v1";

type Counts = {
  budgets: number;
  goals: number;
  password: boolean;
  synced: boolean;
};

// Tracks the first-setup progress from real data and guides the next action.
// Secondary setup options stay collapsed until requested.
//
// Резервной копии здесь нет. Полоса «копии нет» над главной тоже убрана — по
// просьбе владельца: предупреждение без крестика, висящее над каждым запуском,
// мешало больше, чем помогало. Копия живёт в настройках, там же — копии по
// расписанию.
export function SetupChecklist({
  hasAccounts,
  hasEntries
}: {
  hasAccounts: boolean;
  hasEntries: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const dataVersion = useDataVersion();
  const { t } = useI18n();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(STORAGE_KEY) === "true";
    } catch {
      return false; // хранилище недоступно — подсказка видна
    }
  });

  // The next step only needs the dashboard data. Defer the four
  // optional checks until the user actually opens the list.
  useEffect(() => {
    if (dismissed || !expanded) return;
    let cancelled = false;
    void Promise.all([
      apiClient.get("/budgets").catch(() => null),
      apiClient.get("/goals").catch(() => null),
      accountService.hasPassword().catch(() => false),
      serverAccount.link().catch(() => null)
    ]).then(([budgets, goals, password, link]) => {
      if (!cancelled)
        setCounts({
          budgets: budgets?.budgets.filter((b) => b.limitAmount > 0).length ?? 0,
          goals: goals?.goals.length ?? 0,
          password,
          synced: link !== null
        });
    });
    return () => {
      cancelled = true;
    };
  }, [expanded, dismissed, dataVersion]);

  async function loadSampleData() {
    setLoadingSample(true);
    try {
      await apiClient.post("/sample");
      toast.success(t("set.toast.sampleLoaded"));
      // Reload rather than router.refresh(): the desktop build is a static
      // export, so refresh() re-renders the same empty server shell and every
      // screen keeps showing zeroes until the app is restarted. This is the same
      // thing the Settings screen does after loading the sample.
      await new Promise((resolve) => setTimeout(resolve, 400));
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("set.toast.sampleError"));
      setLoadingSample(false);
    }
  }

  if (dismissed) return null;

  const steps = [
    {
      done: !!counts?.budgets,
      title: t("sc.s3.title"),
      desc: t("sc.s3.desc"),
      href: "/budgets" as const
    },
    {
      done: !!counts?.goals,
      title: t("sc.s4.title"),
      desc: t("sc.s4.desc"),
      href: "/goals" as const
    },
    // Пароль и второе устройство — по желанию, и поэтому здесь, а не на первом
    // экране: первый запуск больше не спрашивает о пароле, но напомнить стоит.
    {
      done: counts?.password,
      title: t("sc.s5.title"),
      desc: t("sc.s5.desc"),
      href: "/settings?section=security" as const
    },
    {
      done: counts?.synced,
      title: t("sc.s6.title"),
      desc: t("sc.s6.desc"),
      href: "/settings?section=sync" as const
    }
  ];
  function dismiss() {
    try {
      localStorage.setItem(STORAGE_KEY, "true");
    } catch {
      /* ignore */
    }
    setDismissed(true);
  }

  const first = !hasAccounts;
  return (
    <section data-testid="setup-guide" className="rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-muted-foreground">{t("sc.title")}</h3>
        <Button
          variant="ghost"
          size="icon"
          className="-my-1"
          onClick={dismiss}
          aria-label={t("sc.dismiss")}
        >
          <X className="size-4" />
        </Button>
      </div>
      {(first || !hasEntries) && (
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <div className="min-w-0 flex-1 basis-52">
            <h4 className="text-lg font-semibold">{t(first ? "sc.s1.title" : "sc.s2.title")}</h4>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(first ? "sc.firstHint" : "sc.entryHint")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="min-h-11"
              onClick={() =>
                first ? setSettingUp(true) : window.dispatchEvent(new Event("quick-add-open"))
              }
            >
              <Plus className="size-4" />
              {t(first ? "sc.s1.quick" : "common.add")}
            </Button>
            {first && !hasEntries && (
              <Button
                variant="ghost"
                onClick={() => void loadSampleData()}
                disabled={loadingSample}
              >
                {loadingSample ? t("set.data.loading") : t("set.data.loadSample")}
              </Button>
            )}
          </div>
        </div>
      )}
      {!first && (
        <>
          <button
            type="button"
            className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-medium text-primary"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {t("sc.optional")}
            <ChevronDown className={expanded ? "size-4 rotate-180" : "size-4"} />
          </button>
          {expanded &&
            (!counts ? (
              <p role="status">{t("loading.generic")}</p>
            ) : steps.every((step) => step.done) ? (
              <p className="text-sm">{t("sc.finished")}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {steps
                  .filter((step) => !step.done)
                  .map((step) => (
                    <Link
                      key={step.href}
                      href={step.href}
                      className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 p-3 text-sm hover:bg-muted"
                    >
                      <div>
                        <p className="font-medium">{step.title}</p>
                        <p className="text-xs text-muted-foreground">{step.desc}</p>
                      </div>
                      <ArrowRight className="size-4 shrink-0" />
                    </Link>
                  ))}
              </div>
            ))}
        </>
      )}
      <AccountsQuickSetup open={settingUp} onOpenChange={setSettingUp} />
    </section>
  );
}
