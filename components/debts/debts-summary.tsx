"use client";

import { CalendarClock, Landmark, Percent, Wallet } from "lucide-react";

import { HeroCard } from "@/components/ui/hero-card";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { useApiPageData } from "@/hooks/use-api-page-data";
import type { LiabilitiesPageData } from "@/lib/data";
import { activeDebts } from "@/lib/debts/settled";
import { formatCurrency, formatDate, formatDecimal } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";

// Head of the debts screen. Settled debts keep their record but count nowhere,
// so every figure here is built from the active ones only.
export function DebtsSummary({ data }: { data: LiabilitiesPageData }) {
  const { t } = useI18n();
  // Пока первое чтение не вернулось — заглушки вместо «0 ₽» (см. HeroCard).
  const { data: pageData, ready } = useApiPageData(data, "/debts");
  const loading = !ready;
  const currency = pageData.currency;

  if (ready && !pageData.liabilities.length) return null;
  const active = activeDebts(pageData.liabilities);
  // Totalled by the API, where the exchange rates are: debts are kept each in
  // its own currency, and the rate is weighted by what is still owed so a big
  // cheap loan and a small expensive one do not average into something that
  // describes neither.
  const totals = pageData.totals;
  const balance = totals?.balance ?? 0;
  const original = totals?.original ?? 0;
  const repaid = totals?.repaid ?? 0;
  const share = original > 0 ? repaid / original : 0;
  const monthly = totals?.monthly ?? 0;
  const rate = totals?.rate ?? 0;
  const nextDue = totals?.nextDue ?? null;

  return (
    <>
      <HeroCard
        loading={loading}
        label={t("debt.hero.label")}
        value={formatCurrency(balance, currency)}
        caption={t("debt.hero.caption", { count: active.length })}
        changeLabel={
          original > 0 ? t("debt.hero.repaid", { percent: Math.round(share * 100) }) : undefined
        }
        progress={original > 0 ? share : null}
      />
      <StatGrid title={t("dash.widget.overview")}>
        <StatTile
          loading={loading}
          label={t("debt.tile.monthly")}
          hint="tip.debt.tile.monthly"
          value={formatCurrency(monthly, currency)}
          caption={t("debt.tile.monthlyCaption")}
          icon={Wallet}
        />
        <StatTile
          loading={loading}
          label={t("debt.tile.rate")}
          hint="tip.debt.tile.rate"
          value={`${formatDecimal(rate, 1)}%`}
          caption={t("debt.tile.rateCaption")}
          icon={Percent}
          tone={rate >= 20 ? "danger" : "default"}
        />
        <StatTile
          loading={loading}
          label={t("debt.tile.due")}
          value={nextDue ? (nextDue.isDue ? t("debt.tile.dueNow") : formatDate(nextDue.date)) : "—"}
          caption={nextDue?.isDue ? t("debt.tile.dueNowCaption") : t("debt.tile.dueCaption")}
          icon={CalendarClock}
          tone={nextDue?.isDue ? "danger" : "default"}
        />
        <StatTile
          loading={loading}
          label={t("debt.tile.repaid")}
          hint="tip.debt.tile.repaid"
          value={formatCurrency(repaid, currency)}
          caption={t("debt.tile.repaidCaption")}
          icon={Landmark}
          tone="success"
        />
      </StatGrid>
    </>
  );
}
