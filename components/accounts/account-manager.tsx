"use client";

import { requestQuickAdd } from "@/lib/transactions/quick-add-request";
import { ArrowRightLeft, Edit2, Plus, ReceiptText, Scale, Trash2, WalletCards } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useState } from "react";
import { toast } from "sonner";

import { earnsInterest, interestSchedule, totalInterest } from "@/lib/accounts/interest";
import { depositOutlook } from "@/lib/accounts/deposits";
import { apiClient } from "@/lib/api/client";
import type { AccountsPageData } from "@/lib/data";
import { currencyLabel, SUPPORTED_CURRENCIES } from "@/lib/currency";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { Button } from "@/components/ui/button";
import { AnimatedMoney } from "@/components/ui/animated-value";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import {
  Dialog,
  DialogContent,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@/components/ui/table";
import { InfoHint } from "@/components/info-hint";
import { ReconcileDialog } from "@/components/accounts/reconcile-dialog";
import { todayDay } from "@/lib/transactions/date";

export function AccountManager({ data }: { data: AccountsPageData }) {
  const router = useRouter();
  const { t } = useI18n();
  const { data: pageData, reload } = useApiPageData(data, "/accounts");
  const { run } = useApiMutation();
  const [archivingAccount, setArchivingAccount] = useState<
    AccountsPageData["accounts"][number] | null
  >(null);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("default");
  const visible = pageData.accounts.filter(a =>
    [a.name, a.currency, t(`accountType.${a.type}`)].join(" ").toLowerCase().includes(query.trim().toLowerCase())
  );
  if (order === "balance") visible.sort((a, b) => (b.baseBalance ?? b.balance) - (a.baseBalance ?? a.balance));
  if (order === "name") visible.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const transfer = (fromAccountId: string) => requestQuickAdd({ type: "TRANSFER", fromAccountId });
  const [addOpen, setAddOpen] = useState(false);
  const [reconciling, setReconciling] = useState<AccountsPageData["accounts"][number] | null>(null);
  const [editingAccount, setEditingAccount] = useState<AccountsPageData["accounts"][number] | null>(
    null
  );

  async function refresh() {
    await reload();
    router.refresh();
  }

  async function submitAccount(event: FormEvent<HTMLFormElement>, method: "POST" | "PUT") {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());

    await run(
      () =>
        method === "POST"
          ? apiClient.post("/accounts", payload)
          : apiClient.put("/accounts", payload),
      {
        success: method === "POST" ? t("acc.toast.added") : t("acc.toast.updated"),
        error: t("acc.toast.saveError"),
        onSuccess: async () => {
          if (method === "POST") setAddOpen(false);
          else setEditingAccount(null);
          await refresh();
        }
      }
    );
  }

  async function removeAccount(account: AccountsPageData["accounts"][number]) {
    // Archiving takes the account out of every total, so a balance still on it
    // would drop out of capital with nothing to show for it. Where the money
    // goes is asked first.
    if (account.balance !== 0) {
      setArchivingAccount(account);
      return;
    }
    await archive(account.id);
  }

  async function archive(id: string) {
    await run(() => apiClient.delete(`/accounts?id=${encodeURIComponent(id)}`), {
      success: t("acc.toast.archived"),
      error: t("acc.toast.archiveError"),
      onSuccess: async () => {
        setArchivingAccount(null);
        await refresh();
      }
    });
  }

  async function archiveWithTransfer(account: AccountsPageData["accounts"][number], toId: string) {
    if (toId !== "writeOff") {
      try {
        // Минус гасится тем, что ПРИДЁТ на этот счёт, в его валюте: сумма
        // остатка, списанная со счёта в другой валюте, закрывала бы долг по
        // курсу — 100 ₽ вместо 100 $.
        await apiClient.post("/transactions", {
          action: "transfer",
          ...(account.balance > 0
            ? { amount: String(account.balance) }
            : { toAmount: String(Math.abs(account.balance)) }),
          fromAccountId: account.balance > 0 ? account.id : toId,
          toAccountId: account.balance > 0 ? toId : account.id,
          date: todayDay(),
          description: t("acc.archive.transferNote", { name: account.name })
        });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("acc.toast.archiveError"));
        return;
      }
    }
    await archive(account.id);
  }

  return (
    <div className="space-y-4">
      {/* The total lives in the headline card at the top of the screen now, and
          the "add" button moved onto the list's own header — one card, one
          number, no repetition. */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-1.5">
            {t("acc.title")}
            <InfoHint text="tip.acc.title" />
          </CardTitle>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="size-4" />
                {t("acc.addButton")}
              </Button>
            </DialogTrigger>
            <AccountDialog
              title={t("acc.new")}
              onSubmit={(event) => submitAccount(event, "POST")}
            />
          </Dialog>
        </CardHeader>
        <CardContent>
          {pageData.accounts.length === 0 ? (
            <EmptyState
              icon={WalletCards}
              title={t("acc.empty.title")}
              description={t("acc.empty.desc")}
              action={
                <Button onClick={() => setAddOpen(true)}>
                  <Plus className="size-4" />
                  {t("acc.empty.cta")}
                </Button>
              }
            />
          ) : (
            <>
              {(pageData.accounts.length > 3 || query || order !== "default") && (
                <div className="mb-3 flex items-center gap-2">
                  <input type="search" value={query} onChange={event => setQuery(event.target.value)}
                    aria-label={t("rev.find")} placeholder={t("shell.search")}
                    className="h-11 min-w-0 flex-1 rounded-xl border bg-background px-3 text-sm" />
                  <select value={order} aria-label={t("rev.sort")} onChange={event => setOrder(event.target.value)}
                    className="h-11 min-w-0 max-w-[52%] rounded-xl border bg-card px-2 text-sm">
                    <option value="default">{t("rev.defaultOrder")}</option>
                    <option value="balance">{t("rev.byBalance")}</option>
                    <option value="name">{t("rev.byName")}</option>
                  </select>
                </div>
              )}
              {!visible.length && <p role="status" className="my-4 text-center text-sm text-muted-foreground">{t("rev.noAccounts")}</p>}
              <div className="hidden lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("common.name")}</TableHead>
                      <TableHead>{t("common.type")}</TableHead>
                      <TableHead>{t("common.currency")}</TableHead>
                      <TableHead className="text-right">{t("common.balance")}</TableHead>
                      <TableHead className="w-28 text-right">{t("common.actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visible.map((account) => (
                      <TableRow key={account.id} className="group reveal transition-colors hover:bg-primary/5">
                        <TableCell className="font-medium">
                          <Link
                            href={`/transactions?accountId=${encodeURIComponent(account.id)}`}
                            className="inline-flex items-center gap-2 hover:text-primary hover:underline"
                            title={t("acc.showTransactions", { name: account.name })}
                          >
                            <WalletCards aria-hidden className="size-4 shrink-0 text-primary transition-transform motion-safe:group-hover:-rotate-6" />
                            {account.name}
                          </Link>
                        </TableCell>
                        <TableCell>
                          {t(`accountType.${account.type}`)}
                          <InterestNote account={account} />
                        </TableCell>
                        <TableCell>{account.currency}</TableCell>
                        <TableCell className="text-right font-semibold">
                          <AnimatedMoney value={account.balance} currency={account.currency} />
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap justify-end gap-0.5 [&_button]:size-9 [&_a]:size-9 [&_button:last-child]:ml-1">
                            {pageData.accounts.length > 1 && <Button variant="ghost" size="icon"
                              aria-label={t("rev.from", { name: account.name })} title={t("rev.send")}
                              onClick={() => transfer(account.id)}><ArrowRightLeft /></Button>}
                            <Button
                              asChild
                              variant="ghost"
                              size="icon"
                              title={t("acc.transactionsAria")}
                              aria-label={t("acc.transactionsAria")}
                            >
                              <Link
                                href={`/transactions?accountId=${encodeURIComponent(account.id)}`}
                              >
                                <ReceiptText className="size-4" />
                              </Link>
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={t("recon.open")}
                              aria-label={t("recon.open")}
                              onClick={() => setReconciling(account)}
                              data-testid="reconcile-open"
                            >
                              <Scale className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title={t("common.editAria")}
                              aria-label={t("acc.edit")}
                              onClick={() => setEditingAccount(account)}
                            >
                              <Edit2 className="size-4" />
                            </Button>
                            <form
                              onSubmit={(event) => {
                                event.preventDefault();
                                void removeAccount(account);
                              }}
                            >
                              <Button
                                type="submit"
                                variant="ghost"
                                size="icon"
                                title={t("acc.archiveAria")}
                                aria-label={t("acc.archiveAria")}
                              >
                                <Trash2 className="size-4 text-destructive" />
                              </Button>
                            </form>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="stagger grid gap-3 lg:hidden">
                {visible.map((account) => (
                  <div key={account.id} className="reveal rounded-xl bg-muted/40 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-[7rem] flex-1">
                        <p className="flex items-center gap-2 font-semibold [overflow-wrap:anywhere]"><WalletCards aria-hidden className="size-4 shrink-0 text-primary" />{account.name}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {account.name.trim().toLowerCase() !== t(`accountType.${account.type}`).toLowerCase() &&
                            t(`accountType.${account.type}`) + " · "}
                          {account.currency}
                        </p>
                        <InterestNote account={account} />
                      </div>
                      <p className="max-w-full font-semibold tabular-nums [overflow-wrap:anywhere]">
                        <AnimatedMoney value={account.balance} currency={account.currency} />
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {pageData.accounts.length > 1 && (
                        <Button size="sm" className="min-h-11 flex-1 px-2" aria-label={t("rev.from", { name: account.name })}
                          onClick={() => transfer(account.id)}><ArrowRightLeft />{t("rev.send")}</Button>
                      )}
                      <Button asChild variant="outline" size="sm" className="min-h-11 flex-1 px-2">
                        <Link href={`/transactions?accountId=${encodeURIComponent(account.id)}`}>
                          <ReceiptText className="size-4" />
                          {t("common.transactions")}
                        </Link>
                      </Button>
                      <div className="grid w-full grid-cols-3 items-center gap-1">
                      <Button variant="ghost" size="sm" className="min-h-11 w-full min-w-0 flex-col gap-1 px-0 text-xs sm:flex-row sm:gap-2 sm:text-sm" onClick={() => setReconciling(account)}>
                        <Scale className="size-4" />
                        {t("recon.short")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm" className="min-h-11 w-full min-w-0 flex-col gap-1 px-0 text-xs sm:flex-row sm:gap-2 sm:text-sm"
                        onClick={() => setEditingAccount(account)}
                      >
                        <Edit2 className="size-4" />
                        {t("common.edit")}
                      </Button>
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          void removeAccount(account);
                        }}
                      >
                        <Button type="submit" variant="ghost" size="sm" className="min-h-11 w-full min-w-0 flex-col gap-1 px-0 text-xs sm:flex-row sm:gap-2 sm:text-sm">
                          <Trash2 className="size-4 text-destructive" />
                          {t("common.archive")}
                        </Button>
                      </form>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <ReconcileDialog
        account={reconciling}
        onOpenChange={(open) => (open ? null : setReconciling(null))}
        onDone={() => void reload()}
      />

      {/* Single controlled dialog for editing any account */}
      <Dialog
        open={editingAccount !== null}
        onOpenChange={(open) => {
          if (!open) setEditingAccount(null);
        }}
      >
        {editingAccount && (
          <AccountDialog
            title={t("acc.edit")}
            account={editingAccount}
            onSubmit={(event) => submitAccount(event, "PUT")}
          />
        )}
      </Dialog>

      <Dialog
        open={archivingAccount !== null}
        onOpenChange={(open) => {
          if (!open) setArchivingAccount(null);
        }}
      >
        {archivingAccount && (
          <ArchiveAccountDialog
            account={archivingAccount}
            accounts={pageData.accounts.filter((item) => item.id !== archivingAccount.id)}
            onConfirm={(destination) => void archiveWithTransfer(archivingAccount, destination)}
          />
        )}
      </Dialog>
    </div>
  );
}

// Archiving an account with money still on it asks where that money goes: onto
// another account, or written off on purpose. Without the question the balance
// simply left capital — the account is excluded from every total the moment it
// is archived.
function ArchiveAccountDialog({
  account,
  accounts,
  onConfirm
}: {
  account: AccountsPageData["accounts"][number];
  accounts: AccountsPageData["accounts"];
  onConfirm: (destination: string) => void;
}) {
  const { t } = useI18n();
  const [destination, setDestination] = useState(accounts[0]?.id ?? "writeOff");

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t("acc.archive.title")}</DialogTitle>
      </DialogHeader>
      <p className="text-sm text-muted-foreground">
        {t("acc.archive.holding", {
          name: account.name,
          amount: formatCurrency(account.balance, account.currency)
        })}
      </p>
      <div className="space-y-2">
        <Label>{t("acc.archive.destination")}</Label>
        <Select value={destination} onValueChange={setDestination}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {accounts.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
            <SelectItem value="writeOff">{t("acc.archive.writeOff")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <DialogFooter>
        <Button variant="destructive" onClick={() => onConfirm(destination)}>
          {t("common.archive")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

// The rate an account earns, plus what it adds over a year — the number the
// owner actually wants to see next to a savings balance.
function InterestNote({ account }: { account: AccountsPageData["accounts"][number] }) {
  const { t, locale } = useI18n();
  if (!earnsInterest(account)) return null;
  // Вклад со сроком — доход в месяц и сколько будет к концу; счёт без срока —
  // в месяц и за год.
  const outlook = depositOutlook(account);
  // Срок вклада прошёл — процентов больше нет, и обещать их незачем.
  if (!outlook && account.depositEndsOn) return null;
  if (outlook) {
    const money = (value: number) => formatCurrency(value, account.currency);
    return (
      <p className="mt-1 text-xs text-success" data-testid="deposit-outlook">
        {outlook.endsOn
          ? t("deposit.outlook", {
              monthly: money(outlook.monthly),
              date: new Date(`${outlook.endsOn}T12:00:00`).toLocaleDateString(
                locale === "en" ? "en-GB" : "ru-RU",
                { day: "numeric", month: "short", year: "numeric" }
              ),
              atEnd: money(outlook.atEnd),
              untilEnd: money(outlook.untilEnd)
            })
          : t("deposit.outlookOpen", {
              monthly: money(outlook.monthly),
              untilEnd: money(outlook.untilEnd)
            })}
        {outlook.daysLeft !== null ? (
          <span className="text-muted-foreground">
            {" "}
            · {t("deposit.daysLeft", { days: outlook.daysLeft })}
          </span>
        ) : null}
      </p>
    );
  }
  return (
    <p className="mt-1 text-xs text-success">
      {t("acc.interest.year", {
        rate: account.interestRate ?? 0,
        total: formatCurrency(
          totalInterest(interestSchedule(account, new Date(), 365)),
          account.currency
        )
      })}
    </p>
  );
}

function AccountDialog({
  title,
  account,
  onSubmit
}: {
  title: string;
  account?: AccountsPageData["accounts"][number];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const { t, locale } = useI18n();
  // The savings terms only make sense where money is parked, so they follow the
  // chosen type instead of cluttering every account form.
  const [type, setType] = useState(account?.type ?? "DEBIT_CARD");
  const earnsInterest = type === "SAVINGS" || type === "BROKERAGE";

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <form onSubmit={onSubmit} className="grid gap-4">
        {account ? <input type="hidden" name="id" value={account.id} /> : null}
        <div className="space-y-2">
          <Label>{t("common.name")}</Label>
          <Input name="name" defaultValue={account?.name ?? ""} maxLength={100} required />
        </div>
        <div className="space-y-2">
          <Label>{t("common.currency")}</Label>
          {account ? (
            <>
              <input type="hidden" name="currency" value={account.currency} />
              <p className="text-sm font-medium">{account.currency} — {currencyLabel(account.currency, locale)}</p>
              <p className="text-xs text-muted-foreground">{t("acc.fixedCurrency")}</p>
            </>
          ) : (
          <Select name="currency" defaultValue="RUB">
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUPPORTED_CURRENCIES.map((item) => (
                <SelectItem key={item.code} value={item.code}>
                  {item.code} — {currencyLabel(item.code, locale)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          )}
        </div>
        <div className="space-y-2">
          <FieldLabel help={t("help.acc.type")}>{t("common.type")}</FieldLabel>
          <Select name="type" value={type} onValueChange={setType}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="CASH">{t("accountType.CASH")}</SelectItem>
              <SelectItem value="DEBIT_CARD">{t("accountType.DEBIT_CARD")}</SelectItem>
              <SelectItem value="SAVINGS">{t("accountType.SAVINGS")}</SelectItem>
              <SelectItem value="BROKERAGE">{t("accountType.BROKERAGE")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <FieldLabel help={t("help.acc.balance")}>{t("common.balance")}</FieldLabel>
          <Input
            name="balance"
            type="number"
            step="0.01"
            defaultValue={account?.balance ?? 0}
            required
          />
        </div>
        {earnsInterest ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <FieldLabel help={t("help.acc.rate")}>{t("acc.rate")}</FieldLabel>
              <Input
                name="interestRate"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                defaultValue={account?.interestRate ?? ""}
              />
              <p className="text-xs text-muted-foreground">{t("acc.rate.hint")}</p>
            </div>
            {type === "SAVINGS" ? (
              <div className="space-y-2 sm:col-span-2 sm:order-last">
                <Label htmlFor="deposit-ends">{t("deposit.until")}</Label>
                <Input
                  id="deposit-ends"
                  name="depositEndsOn"
                  type="date"
                  defaultValue={account?.depositEndsOn ?? ""}
                />
                <p className="text-xs text-muted-foreground">{t("deposit.untilHint")}</p>
              </div>
            ) : null}
            <div className="space-y-2">
              <FieldLabel help={t("help.acc.compounding")}>{t("acc.compounding")}</FieldLabel>
              <Select
                name="interestCompounding"
                defaultValue={account?.interestCompounding ?? "MONTHLY"}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MONTHLY">{t("acc.compounding.MONTHLY")}</SelectItem>
                  <SelectItem value="QUARTERLY">{t("acc.compounding.QUARTERLY")}</SelectItem>
                  <SelectItem value="YEARLY">{t("acc.compounding.YEARLY")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="submit">{t("common.save")}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
