"use client";

import { LineChart, Plus, RefreshCw } from "lucide-react";

import { PortfolioValueChart } from "@/components/charts/lazy";
import { InfoHint } from "@/components/info-hint";
import { AllocationBar } from "@/components/investments/allocation-bar";
import { HoldingCard } from "@/components/investments/holding-card";
import { HoldingsTable } from "@/components/investments/holdings-table";
import { PortfolioHero } from "@/components/investments/portfolio-hero";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n/context";
import type { InvestmentData } from "@/types/finance";

/** Overview — value, today's move, trend, allocation, holdings. */
export function OverviewTab({
  data,
  dayChangeByTicker,
  expandedTicker,
  onToggle,
  onEdit,
  onRemove,
  onAddPosition,
  onGoToMarket,
  onRefreshMarket
}: {
  data: InvestmentData;
  dayChangeByTicker: Map<string, number>;
  expandedTicker: string | null;
  onToggle: (ticker: string) => void;
  onEdit: (position: InvestmentData["portfolio"][number]) => void;
  onRemove: (ticker: string) => Promise<void>;
  onAddPosition: () => void;
  onGoToMarket: () => void;
  onRefreshMarket: () => void;
}) {
  const { t } = useI18n();
  return data.portfolio.length === 0 ? (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <div className="flex flex-col items-start gap-3">
            <h2 className="text-lg font-semibold">{t("ux.positions")}</h2>
            <p className="flex-1 text-sm text-muted-foreground">{t("ux.start")}</p>
            <Button className="min-h-11 w-full bg-primary text-primary-foreground hover:bg-primary/90" onClick={onAddPosition}>
              <Plus className="size-4" />{t("inv.overviewEmpty.cta")}
            </Button>
          </div>
          <div className="flex flex-col items-start gap-3 border-t pt-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
            <h2 className="text-lg font-semibold">{t("ux.market")}</h2>
            <p className="flex-1 text-sm text-muted-foreground">{t("inv.overviewEmpty.desc")}</p>
            <Button className="min-h-11 w-full" variant="outline" onClick={onGoToMarket}>
              <LineChart className="size-4" />{t("inv.overviewEmpty.toMarket")}
            </Button>
          </div>
        </CardContent>
      </Card>
      <PortfolioHero
        portfolio={data.portfolio}
        currency={data.currency}
        rubPerUnit={data.rubPerUnit}
        dayChangeByTicker={dayChangeByTicker}
        totals={data.totals}
        history={data.history}
      />
    </div>
  ) : (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button className="min-h-11 w-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto" onClick={onAddPosition}>
          <Plus className="size-4" />{t("inv.addSecurity")}
        </Button>
        <Button className="min-h-11 w-full sm:w-auto" type="button" variant="outline" onClick={() => onRefreshMarket()}>
          <RefreshCw className="size-4" />{t("inv.refreshMarket")}
        </Button>
      </div>
      <PortfolioHero
        portfolio={data.portfolio}
        currency={data.currency}
        rubPerUnit={data.rubPerUnit}
        dayChangeByTicker={dayChangeByTicker}
        totals={data.totals}
        history={data.history}
      />
      <PortfolioValueChart
        portfolio={data.portfolio}
        history={data.history}
        currency="RUB"
      />
      <AllocationBar data={data.structure} />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-1.5">
            {t("inv.holdingsTitle")}
            <InfoHint text="tip.inv.holdingsTitle" />
          </CardTitle>

        </CardHeader>
        <CardContent>
          {/* ПК — таблица с сортировкой; телефон — карточки под палец. */}
          <div className="hidden md:block">
            <HoldingsTable
              portfolio={data.portfolio}
              currency="RUB"
              dayChangeByTicker={dayChangeByTicker}
              expandedTicker={expandedTicker}
              onToggle={onToggle}
              onEdit={onEdit}
              onRemove={(ticker) => void onRemove(ticker)}
            />
          </div>
          <div className="stagger grid gap-3 md:hidden">
            {data.portfolio.map((position) => (
              <HoldingCard
                key={position.ticker}
                position={position}
                currency="RUB"
                dayChange={dayChangeByTicker.get(position.ticker)}
                expanded={expandedTicker === position.ticker}
                onToggle={() => onToggle(position.ticker)}
                onEdit={() => onEdit(position)}
                onRemove={() => void onRemove(position.ticker)}
              />
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
