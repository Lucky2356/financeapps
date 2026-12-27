"use client";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  TrendingDown,
  TrendingUp,
  WalletCards
} from "lucide-react";
import Link from "next/link";

import { ForecastBalanceChart } from "@/components/charts/lazy";
import { ForecastEventsCard } from "@/components/forecast/forecast-events-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HeroCard } from "@/components/ui/hero-card";
import { StatGrid } from "@/components/ui/stat-grid";
import { StatTile } from "@/components/ui/stat-tile";
import { formatCurrency, formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import type { ForecastData, ForecastWarning } from "@/types/finance";
import { InfoHint } from "@/components/info-hint";

export function ForecastView({ data }: { data: ForecastData }) {
  const { t } = useI18n();
  const events = data.events.length ? data.events : data.upcomingEvents;
  const next = events[0];
  const risks = data.warnings.filter((item) => item.severity !== "INFO");
  const quiet =
    !next &&
    !data.plannedIncome90d &&
    !data.plannedExpense90d &&
    data.startingBalance === data.forecast30dBalance &&
    data.startingBalance === data.forecast90dBalance;
  const payments = (
    <Button asChild variant="outline" size="sm" className="min-h-11">
      <Link href="/recurring">
        <CalendarClock className="size-4" />
        {t("page.recurring.title")}
      </Link>
    </Button>
  );
  const hero = (
    <HeroCard
      label={t("fc.forecast30")}
      value={formatCurrency(data.forecast30dBalance, data.currency)}
      caption={
        quiet
          ? t("fc.quiet")
          : next
            ? t("fc.next", {
                date: formatDate(next.date),
                amount:
                  (next.type === "INCOME" ? "+" : "−") + formatCurrency(next.amount, data.currency)
              })
            : t("fc.hero.caption")
      }
      changePercent={
        data.startingBalance > 0 && data.forecast30dBalance !== data.startingBalance
          ? ((data.forecast30dBalance - data.startingBalance) / data.startingBalance) * 100
          : null
      }
      trend={quiet ? undefined : data.points.map((point) => point.balance)}
    />
  );
  const overview = (
    <StatGrid title={t("dash.widget.overview")}>
      <StatTile
        label={t("fc.availableNow")}
        hint="tip.fc.availableNow"
        value={formatCurrency(data.startingBalance, data.currency)}
        caption={t("fc.tile.nowCaption")}
        icon={WalletCards}
        href="/accounts"
      />
      <StatTile
        label={t("fc.flow30")}
        hint="tip.fc.flow30"
        value={formatCurrency(data.plannedIncome30d - data.plannedExpense30d, data.currency)}
        caption={t("fc.tile.flowCaption")}
        icon={CalendarClock}
        tone={data.plannedIncome30d >= data.plannedExpense30d ? "success" : "warning"}
      />
      <StatTile
        label={t("fc.forecast90")}
        hint="tip.fc.forecast90"
        value={formatCurrency(data.forecast90dBalance, data.currency)}
        caption={t("fc.tile.horizonCaption")}
        icon={data.forecast90dBalance >= data.startingBalance ? TrendingUp : TrendingDown}
        tone={data.forecast90dBalance >= 0 ? "default" : "danger"}
      />
      <StatTile
        label={t("fc.tile.risks")}
        hint="tip.fc.tile.risks"
        value={String(risks.length)}
        caption={risks[0]?.title ?? t("dfs.noWarnings")}
        icon={risks.length ? AlertTriangle : CheckCircle2}
        tone={
          data.warnings.some((warning) => warning.severity === "CRITICAL") ? "danger" : "default"
        }
      />
    </StatGrid>
  );
  const schedule = <ForecastEventsCard events={events} currency={data.currency} />;
  if (quiet) {
    return (
      <div className="forecast-panel space-y-4">
        {hero}
        {risks.map((warning) => (
          <WarningCard key={warning.id} warning={warning} />
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button asChild variant="ghost" className="min-h-11">
            <Link href="/accounts">
              <WalletCards />
              {t("page.accounts.title")}
            </Link>
          </Button>
          {payments}
        </div>
        <details className="group rounded-xl bg-card px-4 open:pb-4">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-sm font-medium">
            {t("fc.details")}{" "}
            <ChevronDown
              aria-hidden
              className="size-4 transition-transform group-open:rotate-180"
            />
          </summary>
          {overview}
          {schedule}
        </details>
      </div>
    );
  }
  return (
    <div className="forecast-panel space-y-4">
      {hero}
      {overview}

      <section className="forecast-pair grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(340px,0.7fr)]">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="flex items-center gap-1.5">
              {t("fc.balanceForecast")}
              <InfoHint text="tip.fc.balanceForecast" />
            </CardTitle>
            {payments}
          </CardHeader>
          <CardContent>
            <ForecastBalanceChart data={data.points} currency={data.currency} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              {t(risks.length ? "fc.warnings" : "fc.status")}
              <InfoHint text="tip.fc.warnings" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.warnings.map((warning) => (
              <WarningCard key={warning.id} warning={warning} />
            ))}
          </CardContent>
        </Card>
      </section>

      <section className="forecast-pair grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{t("fc.plannedAmounts")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <FlowBox
              label={t("fc.income30")}
              value={data.plannedIncome30d}
              currency={data.currency}
              tone="success"
            />
            <FlowBox
              label={t("fc.expense30")}
              value={data.plannedExpense30d}
              currency={data.currency}
              tone="danger"
            />
            <FlowBox
              label={t("fc.income90")}
              value={data.plannedIncome90d}
              currency={data.currency}
              tone="success"
            />
            <FlowBox
              label={t("fc.expense90")}
              value={data.plannedExpense90d}
              currency={data.currency}
              tone="danger"
            />
          </CardContent>
        </Card>

        {schedule}
      </section>
    </div>
  );
}

function WarningCard({ warning }: { warning: ForecastWarning }) {
  const { t } = useI18n();
  const variant =
    warning.severity === "CRITICAL"
      ? "destructive"
      : warning.severity === "WARNING"
        ? "warning"
        : "info";

  return (
    <article className="rounded-lg border bg-muted/20 p-4">
      <div className="flex items-start justify-between gap-3">
        {warning.severity === "INFO" ? (
          <CheckCircle2 className="size-4 text-success" />
        ) : (
          <AlertTriangle className="size-4 text-warning" />
        )}
        <Badge variant={variant}>{t(`notifSev.${warning.severity}`)}</Badge>
      </div>
      <h3 className="mt-3 text-sm font-semibold">{warning.title}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{warning.description}</p>
    </article>
  );
}

function FlowBox({
  label,
  value,
  currency,
  tone
}: {
  label: string;
  value: number;
  currency: string;
  tone: "success" | "danger";
}) {
  return (
    <div className="rounded-lg border bg-muted/20 p-4">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p
        className={
          tone === "success"
            ? "mt-2 text-2xl font-semibold [overflow-wrap:anywhere] text-success"
            : "mt-2 text-2xl font-semibold [overflow-wrap:anywhere] text-destructive"
        }
      >
        {formatCurrency(value, currency)}
      </p>
    </div>
  );
}
