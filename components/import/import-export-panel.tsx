"use client";
import { TransferPairsCard } from "@/components/transactions/transfer-pairs-card";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Download,
  FileJson,
  Lock,
  RotateCcw,
  ShieldCheck,
  Upload
} from "lucide-react";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { unwrapBackup } from "@/lib/backup/unwrap";
import {
  decryptBackupFile,
  encryptBackupText,
  isEncryptedBackup,
  type EncryptedBackupFile
} from "@/lib/backup/encryption";
import { apiClient } from "@/lib/api/client";
import type { PreUpgradeBackup } from "@/lib/api/LocalApiClient";
import type { ImportPageData, TransactionsPageData } from "@/lib/data";
import { useI18n } from "@/lib/i18n/context";
import { createFileSystemAdapter } from "@/lib/files/createFileSystemAdapter";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import {
  ALL_OPTION,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { BackupSaveDialog } from "@/components/import/backup-save-dialog";
import { CsvImportMapper, type CsvColumnMapping } from "@/services/import/CsvImportMapper";
import { ExportService } from "@/services/export/ExportService";
import { cn } from "@/lib/utils";
import { todayDay } from "@/lib/transactions/date";

const emptyMapping: CsvColumnMapping = {
  dateColumn: "",
  amountColumn: "",
  descriptionColumn: "",
  categoryColumn: "",
  accountColumn: ""
};

type BackupPreview = {
  /** The release that wrote the file. Absent in anything exported before 1.22.3. */
  appVersion: string | null;
  schemaVersion: string;
  exportedAt: string | null;
  accounts: number;
  categories: number;
  transactions: number;
  budgets: number;
  goals: number;
  recurringTransactions: number;
  portfolioItems: number;
  watchlistItems: number;
};

function countArray(value: unknown) {
  return Array.isArray(value) ? value.length : 0;
}

function summarizeBackupPayload(payload: unknown): BackupPreview {
  const envelope = (typeof payload === "object" && payload !== null ? payload : {}) as Record<
    string,
    unknown
  >;
  const data = (unwrapBackup(payload) ?? {}) as Record<string, unknown>;
  const investments = (
    typeof data.investments === "object" && data.investments !== null ? data.investments : {}
  ) as Record<string, unknown>;

  return {
    appVersion: typeof data.appVersion === "string" ? data.appVersion : null,
    schemaVersion: String(data.schemaVersion ?? "—"),
    exportedAt:
      typeof envelope.exportedAt === "string"
        ? envelope.exportedAt
        : typeof data.lastBackupAt === "string"
          ? data.lastBackupAt
          : null,
    accounts: countArray(data.accounts),
    categories: countArray(data.categories),
    transactions: countArray(data.transactions),
    budgets: countArray(data.budgets),
    goals: countArray(data.goals) || countArray(data.savingGoals),
    recurringTransactions: countArray(data.recurringTransactions),
    portfolioItems: countArray(investments.portfolio) || countArray(data.portfolios),
    watchlistItems: countArray(investments.watchlist) || countArray(data.watchlist)
  };
}

export function ImportExportPanel({
  data,
  transactions,
  afterBackup
}: {
  data: ImportPageData;
  transactions: TransactionsPageData["transactions"];
  /** Что встаёт сразу под резервной копией — копии по расписанию. */
  afterBackup?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const { data: pageData, reload: reloadReferences } = useApiPageData(data, "/import");
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const { data: transactionData, ready: ledgerReady, failed: ledgerFailed, reload: reloadTransactions } = useApiPageData(
    {
      source: data.source,
      transactions,
      accounts: data.accounts,
      categories: data.categories,
      rules: [],
      futureDated: { count: 0, net: 0 },
      filters: {},
      pagination: {
        page: 1,
        limit: 20,
        total: transactions.length,
        hasPreviousPage: false,
        hasNextPage: false
      }
    },
    rows.length ? "/transactions?limit=all" : `/transactions?limit=10&from=${fromDay}&to=${toDay}`
  );
  const [fields, setFields] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping>(emptyMapping);
  const [importPending, setImportPending] = useState(false);
  const [exportPending, setExportPending] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const invalidPeriod = !!fromDay && !!toDay && fromDay > toDay;
  const exportCount = useMemo(() => {
    if (invalidPeriod || !ledgerReady || ledgerFailed) return 0;
    if (!rows.length || (!fromDay && !toDay)) return transactionData.pagination.total;
    return transactionData.transactions.reduce((count, row) => {
      const day = row.date.slice(0, 10);
      return count + Number((!fromDay || day >= fromDay) && (!toDay || day <= toDay));
    }, 0);
  }, [invalidPeriod, ledgerReady, ledgerFailed, rows.length, fromDay, toDay, transactionData]);
  const [restorePending, setRestorePending] = useState(false);
  const [preUpgrade, setPreUpgrade] = useState<PreUpgradeBackup | null>(null);
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const [restorePayload, setRestorePayload] = useState<unknown>(null);
  const [restorePreview, setRestorePreview] = useState<BackupPreview | null>(null);
  // Какую копию сейчас сохраняют — окно с паролем одно на обе кнопки.
  const [saveTarget, setSaveTarget] = useState<"current" | "preUpgrade" | null>(null);
  // Выбранный файл заперт паролем: держим его, пока пароль не подойдёт, —
  // неверный пароль не должен заставлять выбирать файл заново.
  const [lockedFile, setLockedFile] = useState<EncryptedBackupFile | null>(null);
  const [unlockPassword, setUnlockPassword] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [undoPending, setUndoPending] = useState(false);
  const [batch, setBatch] = useState(0);
  const [review, setReview] = useState<"all" | "latest" | null>(null);
  const [importStep, setImportStep] = useState<1 | 2 | 3>(1);
  const fileSystem = useMemo(() => createFileSystemAdapter(), []);
  const mapper = useMemo(() => new CsvImportMapper(), []);
  const importPresets = useMemo(() => mapper.presets(), [mapper]);
  const validation = useMemo(
    () => mapper.validateRows(rows, mapping, locale),
    [mapper, mapping, rows, locale]
  );
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  // Rows that match an already-stored transaction or repeat earlier in the file.
  const duplicateIndices = useMemo(
    () => mapper.findDuplicateRows(rows, mapping, transactionData.transactions),
    [mapper, rows, mapping, transactionData.transactions]
  );
  const router = useRouter();

  async function pickCsv() {
    const file = await fileSystem.pickTextFile(".csv,text/csv");
    if (!file) return;

    const parsed = mapper.parse(file.content);
    setFields(parsed.fields);
    setRows(parsed.rows);
    setErrors(parsed.errors);
    // Auto-apply a detected bank preset (catches bank-specific headers the
    // generic aliases miss); fall back to generic column suggestions.
    const detected = mapper.detectPreset(parsed.fields);
    setMapping(
      detected ? mapper.applyPreset(parsed.fields, detected) : mapper.suggestColumns(parsed.fields)
    );
    if (parsed.fields.length > 0) setImportStep(2);
  }

  async function exportLedger(csv: boolean) {
    if (exportPending || !exportCount || invalidPeriod) return;
    setExportPending(true);
    try {
      const params = new URLSearchParams({ limit: "all" });
      if (fromDay) params.set("from", fromDay);
      if (toDay) params.set("to", toDay);
      const { transactions: exportRows } = await apiClient.get(`/transactions?${params}`);
      if (!exportRows.length) {
        toast.info(locale === "en" ? "No transactions in this period" : "За этот период операций нет");
        return;
      }
      const service = new ExportService();
      const parts: string[] = [];
      const batch = 2500;
      for (let start = 0; start < exportRows.length; start += batch) {
        const chunk = exportRows.slice(start, start + batch);
        if (csv) {
          const content = service.transactionsToCsv(anonymous ? chunk.map(row => ({
            ...row, account: { ...row.account, label: "" }, category: { ...row.category, label: "" }, description: ""
          })) : chunk, pageData.accounts);
          parts.push(start ? content.slice(content.indexOf("\n") + 1) : content);
        } else {
          const content = JSON.stringify(anonymous ? chunk.map(row => ({
            date: row.date.slice(0,10), amount: row.amount, type: row.type, currency: row.accountCurrency ?? pageData.currency
          })) : chunk);
          parts.push(content.slice(1,-1));
        }
        if (start + batch < exportRows.length) await new Promise(resolve => setTimeout(resolve, 0));
      }
      const result = csv ? parts.join("\r\n") :
        '{"exportedAt":"' + new Date().toISOString() + '","transactions":[' + parts.join(",") + ']}';
      parts.length = 0;
      await fileSystem.saveTextFile("transactions-export." + (csv ? "csv" : "json"), result,
        csv ? "text/csv;charset=utf-8" : "application/json;charset=utf-8");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("imp.toast.backupError"));
    } finally { setExportPending(false); }
  }

  async function downloadTemplate() {
    const today = new Date();
    const fmt = (d: Date) =>
      `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const content =
      "﻿" +
      [
        t("imp.template.header"),
        t("imp.template.row1", { date: fmt(yesterday) }),
        t("imp.template.row2", { date: fmt(today) })
      ].join("\n");
    await fileSystem.saveTextFile(
      "transactions-import-template.csv",
      content,
      "text/csv;charset=utf-8"
    );
  }

  /**
   * Текст файла копии: как есть или запертый паролем (lib/backup/encryption).
   * Под паролем лежит ровно тот же текст, поэтому восстановление после
   * расшифровки идёт тем же путём, что и для открытого файла.
   */
  async function backupFileText(plain: string, password: string | null): Promise<string> {
    return password ? encryptBackupText(plain, password) : plain;
  }

  async function exportBackup(password: string | null) {
    try {
      const backup = await apiClient.get("/backup");
      const stamp = todayDay();
      const saved = await fileSystem.saveTextFile(
        `financial-assistant-backup-${stamp}.json`,
        await backupFileText(JSON.stringify(backup, null, 2), password),
        "application/json;charset=utf-8"
      );
      if (saved === false) return;
      await apiClient.post("/backup/saved");
      toast.success(t("imp.toast.backupSaved"));
      setSaveTarget(null);
      await reloadReferences();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("imp.toast.backupError"));
    }
  }

  // Книга, отложенная перед переводом на новый формат. Её может не быть вовсе —
  // и это обычное дело: большинство обновлений формат не трогают.
  useEffect(() => {
    let alive = true;
    void apiClient
      .get("/backup/before-upgrade")
      .then((found) => {
        if (alive) setPreUpgrade(found);
      })
      .catch(() => {
        /* копии нет или хранилище не ответило — блока просто не будет */
      });
    return () => {
      alive = false;
    };
  }, []);

  async function exportPreUpgrade(password: string | null) {
    if (!preUpgrade) return;
    try {
      const saved = await fileSystem.saveTextFile(
        `financial-assistant-before-${preUpgrade.toVersion ?? "upgrade"}.json`,
        await backupFileText(
          JSON.stringify(
            { exportedAt: new Date().toISOString(), backup: preUpgrade.backup },
            null,
            2
          ),
          password
        ),
        "application/json;charset=utf-8"
      );
      if (saved === false) return;
      toast.success(t("imp.toast.backupSaved"));
      setSaveTarget(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("imp.toast.backupError"));
    }
  }

  function forgetLockedFile() {
    setLockedFile(null);
    setUnlockPassword("");
    setUnlockError(null);
  }

  async function pickBackupForRestore() {
    setRestorePayload(null);
    setRestorePreview(null);
    forgetLockedFile();
    try {
      const file = await fileSystem.pickTextFile(".json,application/json");
      if (!file) return;
      const parsed = JSON.parse(file.content) as unknown;
      forgetLockedFile();
      if (isEncryptedBackup(parsed)) {
        // Запертый файл: сначала пароль, потом — всё как обычно. Прежний
        // выбор сбрасывается, чтобы кнопка «Восстановить» не восстановила
        // предыдущий файл, пока человек вводит пароль к этому.
        setRestorePayload(null);
        setRestorePreview(null);
        setLockedFile(parsed);
        return;
      }
      setRestorePayload(unwrapBackup(parsed));
      setRestorePreview(summarizeBackupPayload(parsed));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("imp.toast.readError"));
    }
  }

  async function unlockBackup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lockedFile) return;
    setUnlockError(null);
    setUnlocking(true);
    try {
      const parsed = await decryptBackupFile(lockedFile, unlockPassword);
      setRestorePayload(unwrapBackup(parsed));
      setRestorePreview(summarizeBackupPayload(parsed));
      forgetLockedFile();
    } catch (error) {
      // Файл остаётся выбранным: пароль можно ввести ещё раз.
      setUnlockError(error instanceof Error ? error.message : t("imp.toast.readError"));
    } finally {
      setUnlocking(false);
    }
  }

  async function confirmRestoreBackup() {
    if (!restorePayload) {
      toast.error(t("imp.toast.selectFirst"));
      return;
    }

    try {
      setRestorePending(true);
      await apiClient.post("/backup", { backup: restorePayload });
      toast.success(t("imp.toast.restored"));
      setRestoreDialogOpen(false);
      setRestorePayload(null);
      setRestorePreview(null);
      await Promise.all([reloadReferences(), reloadTransactions()]);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("imp.toast.restoreError"));
    } finally {
      setRestorePending(false);
    }
  }

  async function submitImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (importPending || !ledgerReady || ledgerFailed) return;
    const rowsToImport =
      skipDuplicates && duplicateIndices.size > 0
        ? rows.filter((_, index) => !duplicateIndices.has(index))
        : rows;
    if (!rowsToImport.length) return;
    setImportPending(true);
    const payload = {
      rows: JSON.stringify(rowsToImport),
      ...mapping
    };

    try {
      const result = await apiClient.post("/import", payload);
      toast.success(
        t("imp.toast.imported", { imported: result.imported, skipped: result.skipped })
      );
      if (result.imported > 0) {
        setBatch((n) => n + 1);
        setReview("latest");
      }
      setImportStep(1);
      setFields([]);
      setRows([]);
      setMapping(emptyMapping);
      await Promise.all([reloadReferences(), reloadTransactions()]);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("imp.toast.importError"));
    } finally { setImportPending(false); }
  }

  async function undoLastImport() {
    try {
      setUndoPending(true);
      const result = await apiClient.post("/import/undo", {});
      setReview(null);
      if (result.removed > 0) {
        toast.success(t("imp.toast.undone", { removed: result.removed }));
      } else {
        toast.info(t("imp.toast.nothingUndo"));
      }
      await Promise.all([reloadReferences(), reloadTransactions()]);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("imp.toast.undoError"));
    } finally {
      setUndoPending(false);
    }
  }

  const stepLabels = [t("imp.step.upload"), t("imp.step.mapping"), t("imp.step.import")] as const;
  const lastBackupLabel = pageData.lastBackupAt
    ? new Date(pageData.lastBackupAt).toLocaleString(locale === "en" ? "en-US" : "ru-RU", {
        dateStyle: "medium",
        timeStyle: "short"
      })
    : t("imp.neverBackup");

  return (
    <div className="space-y-4">
      {/* ── Копия данных ─────────────────────────────────── */}
      <Card>
        <CardHeader className="border-b bg-muted/20">
          <CardTitle>{t("imp.backupTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-5">
          <div
            className={cn(
              "rounded-lg border p-4 text-sm",
              pageData.backupReminderDue
                ? "border-warning/30 bg-warning/10"
                : "border-success/30 bg-success/10"
            )}
          >
            <div className="flex items-start gap-3">
              {pageData.backupReminderDue ? (
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
              ) : (
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
              )}
              <div>
                <p className="font-medium">
                  {pageData.backupReminderDue ? t("imp.backupDue") : t("imp.backupFresh")}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {t("imp.lastBackup", { label: lastBackupLabel })}
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setSaveTarget("current")}>
              <Download className="size-4" />
              {t("imp.downloadBackup")}
            </Button>
            <BackupSaveDialog
              open={saveTarget !== null}
              onOpenChange={(open) => {
                if (!open) setSaveTarget(null);
              }}
              onSave={(password) =>
                saveTarget === "preUpgrade" ? exportPreUpgrade(password) : exportBackup(password)
              }
            />
            <Dialog
              open={restoreDialogOpen}
              onOpenChange={(open) => {
                setRestoreDialogOpen(open);
                if (!open) {
                  setRestorePayload(null);
                  setRestorePreview(null);
                  forgetLockedFile();
                }
              }}
            >
              <DialogTrigger asChild>
                <Button type="button" variant="outline" disabled={restorePending}>
                  <RotateCcw className="size-4" />
                  {t("imp.restoreBackup")}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t("imp.restoreTitle")}</DialogTitle>
                  <DialogDescription>{t("imp.restoreDesc")}</DialogDescription>
                </DialogHeader>
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <p>{t("imp.restoreWarn")}</p>
                  </div>
                </div>
                {lockedFile ? (
                  <form
                    onSubmit={unlockBackup}
                    className="space-y-3 rounded-lg border bg-muted/20 p-4 text-sm"
                  >
                    <div className="flex items-start gap-3">
                      <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div>
                        <p className="font-medium">{t("backupLock.title")}</p>
                        <p className="mt-1 text-muted-foreground">{t("backupLock.lead")}</p>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="backup-unlock-password">{t("backupLock.password")}</Label>
                      <Input
                        id="backup-unlock-password"
                        type="password"
                        autoComplete="off"
                        value={unlockPassword}
                        onChange={(event) => setUnlockPassword(event.target.value)}
                      />
                    </div>
                    {unlockError ? (
                      <p role="alert" className="text-destructive">
                        {unlockError}
                      </p>
                    ) : null}
                    <Button type="submit" size="sm" disabled={unlocking || !unlockPassword}>
                      {unlocking ? t("backupLock.opening") : t("backupLock.open")}
                    </Button>
                  </form>
                ) : null}
                {restorePreview ? (
                  <div className="rounded-lg border bg-muted/20 p-4 text-sm">
                    <p className="font-medium">{t("imp.selectedBackup")}</p>
                    <div className="mt-3 grid gap-2 text-muted-foreground min-[420px]:grid-cols-2">
                      {/* Two different numbers, and only one of them means
                          anything to a person: the release that wrote the file.
                          The schema number is what restore actually checks, so
                          it stays — under its own name, not under "Версия". */}
                      <span>{t("imp.bVersion", { v: restorePreview.appVersion ?? "—" })}</span>
                      <span>{t("imp.bSchema", { v: restorePreview.schemaVersion })}</span>
                      <span>
                        {t("imp.bDate", {
                          d: restorePreview.exportedAt
                            ? new Date(restorePreview.exportedAt).toLocaleString(
                                locale === "en" ? "en-US" : "ru-RU"
                              )
                            : t("imp.dateNone")
                        })}
                      </span>
                      <span>{t("imp.bAccounts", { n: restorePreview.accounts })}</span>
                      <span>{t("imp.bCategories", { n: restorePreview.categories })}</span>
                      <span>{t("imp.bTransactions", { n: restorePreview.transactions })}</span>
                      <span>{t("imp.bBudgets", { n: restorePreview.budgets })}</span>
                      <span>{t("imp.bGoals", { n: restorePreview.goals })}</span>
                      <span>
                        {t("imp.bRecurring", { n: restorePreview.recurringTransactions })}
                      </span>
                      <span>{t("imp.bPortfolio", { n: restorePreview.portfolioItems })}</span>
                      <span>{t("imp.bWatchlist", { n: restorePreview.watchlistItems })}</span>
                    </div>
                  </div>
                ) : null}
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={pickBackupForRestore}
                    disabled={restorePending}
                  >
                    {t("imp.pickFile")}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={confirmRestoreBackup}
                    disabled={restorePending || !restorePayload}
                  >
                    {restorePending ? t("imp.restoring") : t("imp.restoreConfirm")}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
          <p className="text-xs text-muted-foreground">{t("imp.backupIncludes")}</p>

          {preUpgrade ? (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
              <p className="text-sm font-medium">{t("imp.preUpgradeTitle")}</p>
              <p className="text-xs text-muted-foreground">{t("imp.preUpgradeLead")}</p>
              <p className="text-xs text-muted-foreground">
                {t("imp.preUpgradeFrom")} {preUpgrade.fromVersion} → {preUpgrade.toVersion}
                {preUpgrade.savedAt
                  ? ` · ${new Date(preUpgrade.savedAt).toLocaleDateString(locale)}`
                  : ""}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setSaveTarget("preUpgrade")}
                className="h-auto w-full whitespace-normal py-2 sm:w-auto"
              >
                <Download className="size-4" />
                {t("imp.preUpgradeSave")}
              </Button>
            </div>
          ) : null}

          {/* A copy is for this app; these two are for anything else — kept
                quiet and on one line, because that is how often they are used. */}
          {invalidPeriod && <p role="alert">{locale === "en" ? "Check the date range" : "Проверьте даты периода"}</p>}
          <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
            <span className="text-muted-foreground">{t("imp.exportTitle")} · {exportCount}</span>
            <details className="w-full">
              <summary className="cursor-pointer py-2">{locale === "en" ? "Period and privacy" : "Период и конфиденциальность"}</summary>
              <div className="flex flex-wrap gap-3 py-2">
                <label>{locale === "en" ? "From" : "С"} <input className="rounded border bg-background p-2" type="date" value={fromDay} max={toDay} onChange={e => setFromDay(e.target.value)}/></label>
                <label>{locale === "en" ? "To" : "По"} <input className="rounded border bg-background p-2" type="date" value={toDay} min={fromDay} onChange={e => setToDay(e.target.value)}/></label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={anonymous} onChange={e => setAnonymous(e.target.checked)}/>{locale === "en" ? "Omit names and descriptions" : "Без названий и описаний"}</label>
              </div>
            </details>
            <Button type="button" variant="ghost" size="sm" onClick={() => void exportLedger(true)} disabled={exportPending || !exportCount || invalidPeriod}>
              <Download className="size-4" />
              CSV
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => void exportLedger(false)} disabled={exportPending || !exportCount || invalidPeriod}>
              <FileJson className="size-4" />
              JSON
            </Button>
            <span className="text-xs text-muted-foreground">{anonymous ? (locale === "en" ? "Dates and amounts remain visible." : "Даты и суммы останутся видны.") : t("imp.exportHint")}</span>
          </div>
        </CardContent>
      </Card>

      {afterBackup}
      <div className="space-y-2 scroll-mt-24" id="review-transfers">
        <Button
          type="button"
          className="min-h-11"
          variant="outline"
          aria-expanded={review === "all"}
          onClick={() => setReview(review === "all" ? null : "all")}
        >
          {t("pairs.check")}
        </Button>
        {review && <TransferPairsCard key={review + batch} latest={review === "latest"} />}
      </div>

      {/* ── Import Wizard ────────────────────────────────────── */}
      <Card>
        <CardHeader className="border-b bg-muted/20">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>{t("imp.csvTitle")}</CardTitle>
            {/* Step indicator */}
            <div className="flex items-center gap-1">
              {stepLabels.map((label, i) => {
                const step = (i + 1) as 1 | 2 | 3;
                const done = step < importStep;
                const active = step === importStep;
                return (
                  <div key={label} className="flex items-center">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "flex size-6 items-center justify-center rounded-full text-xs font-semibold transition-colors",
                          done
                            ? "bg-primary text-primary-foreground"
                            : active
                              ? "border-2 border-primary text-primary"
                              : "border-2 border-muted-foreground/40 text-muted-foreground"
                        )}
                      >
                        {done ? <CheckCircle2 className="size-3.5" /> : step}
                      </span>
                      <span
                        className={cn(
                          "hidden text-xs font-medium sm:block",
                          active ? "text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {label}
                      </span>
                    </div>
                    {i < 2 && <ChevronRight className="mx-1.5 size-3.5 text-muted-foreground/40" />}
                  </div>
                );
              })}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          {/* ── Step 1: Source ── */}
          {importStep === 1 && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">{t("imp.intro")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void pickCsv().catch(error => toast.error(error instanceof Error ? error.message : t("imp.toast.importError")))}
                  className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-primary/30 bg-primary/5 p-6 text-center transition-colors hover:border-primary/60 hover:bg-primary/10"
                >
                  <Upload className="size-8 text-primary" />
                  <div>
                    <p className="font-semibold">{t("imp.uploadCsv")}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t("imp.uploadHint")}</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={downloadTemplate}
                  className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed bg-muted/30 p-6 text-center transition-colors hover:bg-muted/50"
                >
                  <Download className="size-8 text-muted-foreground" />
                  <div>
                    <p className="font-semibold">{t("imp.downloadTemplate")}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t("imp.templateHint")}</p>
                  </div>
                </button>
              </div>

              {errors.length > 0 && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                  {errors.slice(0, 3).join("; ")}
                </div>
              )}

              <div className="rounded-lg border bg-muted/20 p-4">
                <p className="text-sm font-medium">{t("imp.howTitle")}</p>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {["imp.how1", "imp.how2", "imp.how3", "imp.how4"].map((key) => (
                    <li key={key} className="flex items-start gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                      {t(key)}
                    </li>
                  ))}
                </ul>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={undoLastImport}
                disabled={undoPending}
              >
                <RotateCcw className="size-4" />
                {undoPending ? t("imp.undoing") : t("imp.undo")}
              </Button>
            </div>
          )}

          {/* ── Step 2: Column Mapping ── */}
          {importStep === 2 && fields.length > 0 && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {t("imp.mapIntro", { star: "*" })
                  .split("*")
                  .flatMap((part, i) =>
                    i === 0
                      ? [part]
                      : [
                          <span key={i} className="font-semibold text-destructive">
                            *
                          </span>,
                          part
                        ]
                  )}
              </p>
              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="text-sm font-medium">{t("imp.presets")}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {importPresets.map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      title={preset.description}
                      onClick={() => setMapping(mapper.applyPreset(fields, preset.id))}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1">
                    <Label>{t("common.date")}</Label>
                    <span className="text-xs font-semibold text-destructive">*</span>
                  </div>
                  <ColumnSelect
                    name="dateColumn"
                    fields={fields}
                    value={mapping.dateColumn}
                    onChange={(v) => setMapping((m) => ({ ...m, dateColumn: v }))}
                    required
                  />
                  {mapping.dateColumn && rows[0] && (
                    <p className="truncate text-xs text-muted-foreground">
                      {t("imp.example", { value: String(rows[0][mapping.dateColumn] ?? "—") })}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1">
                    <Label>{t("common.amount")}</Label>
                    <span className="text-xs font-semibold text-destructive">*</span>
                  </div>
                  <ColumnSelect
                    name="amountColumn"
                    fields={fields}
                    value={mapping.amountColumn}
                    onChange={(v) => setMapping((m) => ({ ...m, amountColumn: v }))}
                    required
                  />
                  {mapping.amountColumn && rows[0] && (
                    <p className="truncate text-xs text-muted-foreground">
                      {t("imp.example", { value: String(rows[0][mapping.amountColumn] ?? "—") })}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>
                    {t("tx.col.description")}{" "}
                    <span className="text-xs text-muted-foreground">{t("imp.optional")}</span>
                  </Label>
                  <ColumnSelect
                    name="descriptionColumn"
                    fields={fields}
                    value={mapping.descriptionColumn ?? ""}
                    onChange={(v) => setMapping((m) => ({ ...m, descriptionColumn: v }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>
                    {t("common.category")}{" "}
                    <span className="text-xs text-muted-foreground">{t("imp.optional")}</span>
                  </Label>
                  <ColumnSelect
                    name="categoryColumn"
                    fields={fields}
                    value={mapping.categoryColumn ?? ""}
                    onChange={(v) => setMapping((m) => ({ ...m, categoryColumn: v }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>
                    {t("common.account")}{" "}
                    <span className="text-xs text-muted-foreground">{t("imp.optional")}</span>
                  </Label>
                  <ColumnSelect
                    name="accountColumn"
                    fields={fields}
                    value={mapping.accountColumn ?? ""}
                    onChange={(v) => setMapping((m) => ({ ...m, accountColumn: v }))}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setImportStep(1)}>
                  {t("ob.back")}
                </Button>
                <Button
                  type="button"
                  onClick={() => setImportStep(3)}
                  disabled={!mapping.dateColumn || !mapping.amountColumn}
                >
                  {t("ob.next")}
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 3: Review & Import ── */}
          {importStep === 3 && (
            <form onSubmit={submitImport} className="space-y-4">
              <div className="rounded-lg border bg-muted/20 p-4">
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex size-10 items-center justify-center rounded-full shrink-0",
                      validation.validRows > 0
                        ? "bg-success/15 text-success"
                        : "bg-destructive/15 text-destructive"
                    )}
                  >
                    {validation.validRows > 0 ? (
                      <CheckCircle2 className="size-5" />
                    ) : (
                      <AlertTriangle className="size-5" />
                    )}
                  </div>
                  <div>
                    <p className="font-semibold">
                      {validation.validRows > 0
                        ? t("imp.readyToImport", {
                            valid: validation.validRows,
                            total: rows.length
                          })
                        : t("imp.noRows")}
                    </p>
                    {rows.length - validation.validRows > 0 && (
                      <p className="text-sm text-muted-foreground">
                        {t("imp.skippedRows", { n: rows.length - validation.validRows })}
                      </p>
                    )}
                  </div>
                </div>
                {validation.warnings.length > 0 && (
                  <ul className="mt-3 max-h-48 overflow-auto space-y-1 text-sm text-muted-foreground">
                    {validation.warnings.map((w, index) => (
                      <li key={index} className="break-words">
                        · {w}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {duplicateIndices.size > 0 && (
                <label className="flex items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(event) => setSkipDuplicates(event.target.checked)}
                    className="size-4"
                  />
                  <span>{t("imp.dupFound", { count: duplicateIndices.size })}</span>
                </label>
              )}

              {/* Предпросмотр ввозимых строк. Он был помечен «hidden md:block»
                  без пары для узкого экрана — на телефоне третий шаг импорта
                  показывал кнопку «Ввезти» и ни одной строки из того, что
                  сейчас ляжет в книгу. Теперь на телефоне это карточки. */}
              <ResponsiveTable
                rows={rows.slice(0, 6).map((row, index) => ({ row, index }))}
                rowKey={({ index }) => String(index)}
                columns={[...new Set([...Object.values(mapping).filter((f): f is string => !!f && fields.includes(f)), ...fields.slice(0, 5)])].map((f, order) => ({
                  header: f,
                  primary: order === 0,
                  className: "whitespace-nowrap",
                  cell: ({ row }: { row: Record<string, unknown> }) => (
                    <span className="block max-w-40 truncate text-xs md:max-w-40">
                      {String(row[f] ?? "")}
                    </span>
                  )
                }))}
                footer={
                  rows.length > 6 ? (
                    <p className="text-center text-xs text-muted-foreground">
                      {t("imp.moreRows", { n: rows.length - 6 })}
                    </p>
                  ) : undefined
                }
              />

              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setImportStep(2)}>
                  {t("ob.back")}
                </Button>
                <Button type="submit" disabled={importPending || !ledgerReady || ledgerFailed || validation.validRows <= (skipDuplicates ? duplicateIndices.size : 0)}>
                  <Upload className="size-4" />
                  {t("imp.importBtn", {
                    n: skipDuplicates
                      ? Math.max(validation.validRows - duplicateIndices.size, 0)
                      : validation.validRows
                  })}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ColumnSelect({
  name,
  fields,
  value,
  onChange,
  required
}: {
  name: string;
  fields: string[];
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Select
      name={name}
      required={required}
      value={value || ALL_OPTION}
      onValueChange={(next) => onChange(next === ALL_OPTION ? "" : next)}
    >
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_OPTION}>{t("imp.notSelected")}</SelectItem>
        {fields.map((field) => (
          <SelectItem key={field} value={field}>
            {field}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
