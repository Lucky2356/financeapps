"use client";

import { Banknote, ChevronDown, CreditCard, LineChart, PiggyBank } from "lucide-react";

import { HeroCard } from "@/components/ui/hero-card";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { useApiPageData } from "@/hooks/use-api-page-data";
import type { AccountsPageData } from "@/lib/data";
import { formatCurrency } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";

// Head of the accounts screen: total balance, then the same money split by the
// kind of account it sits in. Reads its own copy of the page data because the
// static export ships an empty server snapshot.
export function AccountsSummary({ data }: { data: AccountsPageData }) {
  const { t, locale } = useI18n();
  // Пока первое чтение не вернулось — заглушки вместо «0 ₽» (см. HeroCard).
  const { data: pageData, ready } = useApiPageData(data, "/accounts");
  const loading = !ready;
  const currency = pageData.currency;

  // Balances are summed per kind, in the base currency: a dollar account
  // carries what it is worth beside its own balance (`baseBalance`), and
  // adding its bare 100 $ to roubles made the tiles disagree with the total.
  const sumOf = (types: string[]) =>
    pageData.accounts
      .filter((account) => types.includes(account.type))
      .reduce((sum, account) => sum + (account.baseBalance ?? account.balance), 0);

  // Each tile opens the operations of the accounts it sums, so a surprising
  // figure is one tap from its history.
  const linkFor = (types: string[]) => {
    const match = pageData.accounts.find((account) => types.includes(account.type));
    return match ? `/transactions?accountId=${encodeURIComponent(match.id)}` : undefined;
  };

  const tiles = [
    {
      key: "cash",
      label: t("accountType.CASH"),
      value: formatCurrency(sumOf(["CASH"]), currency),
      icon: Banknote,
      href: linkFor(["CASH"])
    },
    {
      key: "cards",
      label: t("accountType.DEBIT_CARD"),
      value: formatCurrency(sumOf(["DEBIT_CARD"]), currency),
      icon: CreditCard,
      href: linkFor(["DEBIT_CARD"])
    },
    {
      key: "savings",
      label: t("accountType.SAVINGS"),
      value: formatCurrency(sumOf(["SAVINGS"]), currency),
      icon: PiggyBank,
      href: linkFor(["SAVINGS"])
    },
    {
      key: "brokerage",
      label: t("accountType.BROKERAGE"),
      value: formatCurrency(sumOf(["BROKERAGE"]), currency),
      icon: LineChart,
      href: "/investments"
    }
  ];

  return (
    <>
      <HeroCard
        loading={loading}
        label={t("acc.hero.label")}
        value={formatCurrency(pageData.totalBalance, currency)}
        caption={t("acc.hero.caption", { count: pageData.accounts.length })}
      />
      {ready && pageData.accounts.length > 0 && (
        <dl className="grid gap-3 rounded-xl bg-card p-4 sm:grid-cols-3">
          {[[locale === "en" ? "Cash and cards" : "Наличные и карты", sumOf(["CASH","DEBIT_CARD"])],
            [t("accountType.SAVINGS"), sumOf(["SAVINGS"])],
            [locale === "en" ? "Brokerage cash" : "Деньги у брокера", sumOf(["BROKERAGE"])]
          ].map(([label, amount]) => <div key={label} className="min-w-0"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">{formatCurrency(Number(amount), currency)}</dd></div>)}
        </dl>
      )}
      <details className="group rounded-xl bg-card px-4 open:pb-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium">
          {t("acc.grouped")} <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </summary>
      <StatGrid title={t("dash.widget.overview")}>
        {tiles.map((tile) => (
          <StatTile
            key={tile.key}
            loading={loading}
            label={tile.label}
            value={tile.value}
            icon={tile.icon}
            href={tile.href}
          />
        ))}
      </StatGrid>
      </details>
    </>
  );
}
