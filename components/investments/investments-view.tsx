"use client";

import { apiClient } from "@/lib/api/client";
import { formatCurrency, formatDate } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";

import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { RecommendationList } from "@/components/recommendation-list";
import { PortfolioBreakdown } from "@/components/investments/portfolio-breakdown";
import { RealizedTaxReport } from "@/components/investments/realized-tax-report";
import { UpcomingPayouts } from "@/components/investments/upcoming-payouts";
import { DividendTracker } from "@/components/investments/dividend-tracker";
import { MarketAlertsPanel } from "@/components/investments/market-alerts-panel";
import { RebalancePanel } from "@/components/investments/rebalance-panel";
import { TaxEstimateCard } from "@/components/investments/tax-estimate-card";
import { Dialog } from "@/components/ui/dialog";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useApiPageData } from "@/hooks/use-api-page-data";
import { useI18n } from "@/lib/i18n/context";
import type { InvestmentData } from "@/types/finance";

import { InvestmentsTabBar, type TabId } from "@/components/investments/investments-tabs";
import { MarketTab } from "@/components/investments/market-tab";
import { PortfolioHero } from "@/components/investments/portfolio-hero";
import { AllocationBar } from "@/components/investments/allocation-bar";
import { OverviewTab } from "@/components/investments/overview-tab";
import { ownedSecurities } from "@/components/investments/owned-securities";
import { PositionDialog } from "@/components/investments/position-dialog";
import { useInvestmentActions } from "@/components/investments/use-investment-actions";
import { useMarketRefresh } from "@/components/investments/use-market-refresh";
import { useSuggestionPicker } from "@/components/investments/use-suggestion-picker";

// Вкладки, окна и подборщик лежат рядом, в своих файлах: здесь — сборка экрана.
export function InvestmentsView({ data: initialData }: { data: InvestmentData }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const { data, reload, ready, failed } = useApiPageData(initialData, "/investments");
  const { run } = useApiMutation();
  const {
    watchlistOpen,
    setWatchlistOpen,
    addPositionOpen,
    setAddPositionOpen,
    editingPosition,
    setEditingPosition,
    refresh,
    submitPosition,
    removePosition,
    addWatchlistTicker,
    removeWatchlistItem
  } = useInvestmentActions({ reload, router, run, t });
  const picker = useSuggestionPicker({ data, locale, run, t, refresh });
  // Active tab + the single security whose inline price chart is expanded.
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [expandedTicker, setExpandedTicker] = useState<string | null>(null);
  const toggleExpand = (ticker: string) =>
    setExpandedTicker((prev) => (prev === ticker ? null : ticker));
  const selectTab = (id: TabId) => {
    setActiveTab(id);
    setExpandedTicker(null);
  };

  const hasMarketData = data.watchlist.length > 0 || data.portfolio.length > 0;

  // Day-change% per ticker, gathered from the curated board + watchlist, so the
  // portfolio hero/cards can show today's move on held positions (best-effort).
  const dayChangeByTicker = new Map<string, number>();
  for (const s of [...data.securities, ...data.watchlist])
    dayChangeByTicker.set(s.ticker, s.changeDay);

  const { refreshMarketPrices } = useMarketRefresh({ hasMarketData, reload, router, t });

  if (!ready) return (
    <output className="block space-y-4" aria-label={t("loading.investments")} aria-busy="true">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-36 w-full rounded-xl" />
      <Skeleton className="h-44 w-full rounded-xl" />
    </output>
  );
  if (failed) return (
    <div role="alert" className="space-y-3 rounded-xl bg-card p-4">
      <p>{t("sync.err.pull")}</p>
      <Button onClick={() => void reload()}>{t("txa.retry")}</Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <InvestmentsTabBar activeTab={activeTab} onSelect={selectTab} />

      {/* ── Overview — value, today's move, trend, allocation, holdings ─────── */}
      {activeTab === "overview" ? (
        <OverviewTab
          historyPanel={data.purchaseDebits?.length ? (
              <details className="rounded-xl border bg-card px-3 py-1 text-sm" data-testid="purchase-debits">
                <summary className="cursor-pointer py-3 font-medium text-primary">{t("buy.history")} · {data.purchaseDebits.length}</summary>
                {data.purchaseDebits.map(row => (
                  <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-3 text-sm">
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <strong>{row.ticker} · {formatCurrency(row.amount, "RUB")}</strong>
                      <p className="text-muted-foreground">{row.accountName} · {formatDate(row.date)}</p>
                    </div>
                    {row.reversedOn ? <span>{t("buy.done")} · {formatDate(row.reversedOn)}</span> :
                      <details className="max-w-md">
                        <summary className="cursor-pointer py-3 text-primary">{t("buy.undo")}</summary>
                        <p className="mb-2">{t("buy.warning")}</p>
                        <Button type="button" onClick={() => void run(
                          () => apiClient.post("/investments", { action: "reversePurchaseDebit", debitId: row.id }),
                          { success: t("buy.done"), error: t("inv.toast.positionSaveError"), onSuccess: refresh }
                        )}>{t("buy.undo")} · {formatCurrency(row.amount, "RUB")}</Button>
                      </details>}
                  </div>
                ))}
              </details>
            ) : null}
          data={data}
          dayChangeByTicker={dayChangeByTicker}
          expandedTicker={expandedTicker}
          onToggle={toggleExpand}
          onEdit={setEditingPosition}
          onRemove={removePosition}
          onAddPosition={() => setAddPositionOpen(true)}
          onGoToMarket={() => selectTab("market")}
          onRefreshMarket={() => refreshMarketPrices()}
        />
      ) : null}

      

      {/* ── Market — watchlist + search + picker ───────────────────────────── */}
      {activeTab === "market" ? (
        <MarketTab
          data={data}
          hasMarketData={hasMarketData}
          expandedTicker={expandedTicker}
          onToggle={toggleExpand}
          watchlistOpen={watchlistOpen}
          setWatchlistOpen={setWatchlistOpen}
          onAddWatchlistTicker={addWatchlistTicker}
          onRemoveWatchlistItem={removeWatchlistItem}
          onRefreshMarket={() => refreshMarketPrices()}
          picker={picker}
        />
      ) : null}

      {/* ── Доход — выплаты, продажи, налоги ─────────────────────────────── */}
      {activeTab === "income" ? (
        <div className="space-y-4">
          <UpcomingPayouts />
          <DividendTracker />
          <RealizedTaxReport />
          {data.portfolio.length > 0 && (
            <TaxEstimateCard
              positions={data.portfolio}
              currency={data.currency}
              rubPerUnit={data.rubPerUnit}
            />
          )}
        </div>
      ) : null}

      {/* ── Analytics — structure, sectors, risks & education ──────────────── */}
      {activeTab === "analytics" ? (
        <div className="space-y-4">
          <PortfolioHero detailed portfolio={data.portfolio} currency={data.currency}
            rubPerUnit={data.rubPerUnit} dayChangeByTicker={dayChangeByTicker} totals={data.totals} />
          <AllocationBar data={data.structure} />
          <PortfolioBreakdown
            structure={data.structure}
            sectorStructure={data.sectorStructure}
            assetStructure={data.assetStructure}
            riskProfile={data.riskProfile}
          />

          <RebalancePanel positions={data.portfolio} currency="RUB" />
          <MarketAlertsPanel />

          <section className="grid items-start gap-4 lg:grid-cols-2">
            <RecommendationList titleKey="inv.portfolioRisks" items={data.risks} />
            <RecommendationList titleKey="inv.educationTips" items={data.education} />
          </section>
        </div>
      ) : null}

      {/* Disclaimer — legal boilerplate lives at the bottom, out of the way. */}
      <div className="flex items-start gap-2 pt-1 text-xs text-muted-foreground">
        <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
        <p>{t("inv.pageDisclaimer")}</p>
      </div>

      {/* Controlled "add position" dialog, opened from Overview (header + empty). */}
      <Dialog open={addPositionOpen} onOpenChange={setAddPositionOpen}>
        {/* Mounted only while open. The form keeps its state in the component
            itself, and leaving it mounted meant the second security you added
            opened with the first one already chosen — and its quantity still in
            the field. */}
        {addPositionOpen && (
          <PositionDialog
            title={t("inv.addPosition")}
            description={t("inv.addPosition.desc")}
            data={data}
            currency="RUB"
            owned={ownedSecurities(data)}
            onSubmit={submitPosition}
          />
        )}
      </Dialog>

      {/* Single controlled dialog for editing any portfolio position */}
      <Dialog
        open={editingPosition !== null}
        onOpenChange={(open) => {
          if (!open) setEditingPosition(null);
        }}
      >
        {editingPosition && (
          <PositionDialog
            title={t("inv.editTitle", { ticker: editingPosition.ticker })}
            description={t("inv.editDesc")}
            data={data}
            currency="RUB"
            owned={ownedSecurities(data)}
            position={editingPosition}
            onSubmit={submitPosition}
          />
        )}
      </Dialog>
    </div>
  );
}
