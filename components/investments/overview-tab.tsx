"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LineChart, Plus, RefreshCw } from "lucide-react";

import { useMediaQuery } from "@/hooks/use-media-query";
import { PortfolioValueChart } from "@/components/charts/lazy";
import { InfoHint } from "@/components/info-hint";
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
  historyPanel,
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
  historyPanel?: ReactNode;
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
  const [sort, setSort] = useState("value");
  const [query, setQuery] = useState("");
  const holdings = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const narrow = useMediaQuery("(max-width: 1023px)") || compact;
  useEffect(() => {
    const panel = holdings.current;
    if (!panel) return;
    const observer = new ResizeObserver(([entry]) => {
      setCompact(entry.contentRect.width < 37 * parseFloat(getComputedStyle(document.documentElement).fontSize));
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [data.portfolio.length]);
  const term = query.trim().toLowerCase();
  const found = !term ? data.portfolio : data.portfolio.filter(item =>
    (item.ticker + " " + item.name).toLowerCase().includes(term));
  const mobile = !narrow ? [] : [...found].sort((a, b) => {
    if (sort === "day") {
      const first = dayChangeByTicker.get(a.ticker);
      const second = dayChangeByTicker.get(b.ticker);
      return first === undefined ? (second === undefined ? 0 : 1) : second === undefined ? -1 : second - first;
    }
    if (sort === "pnl") return b.pnl - a.pnl;
    if (sort === "name") return a.ticker.localeCompare(b.ticker);
    return b.currentValue - a.currentValue;
  });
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
      {historyPanel}
    </div>
  ) : (
    <div className="space-y-3">
      <PortfolioHero
        portfolio={data.portfolio}
        currency={data.currency}
        rubPerUnit={data.rubPerUnit}
        dayChangeByTicker={dayChangeByTicker}
        totals={data.totals}
        history={data.history}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button className="min-h-11 flex-1 sm:flex-none bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto" onClick={onAddPosition}>
          <Plus className="size-4" />{t("inv.addSecurity")}
        </Button>
        <Button className="min-h-11 min-w-11 px-2 sm:px-4" type="button" variant="outline"
          title={t("inv.refreshMarket")} aria-label={t("inv.refreshMarket")} onClick={() => onRefreshMarket()}>
          <RefreshCw className="size-4" /><span className="hidden sm:inline">{t("inv.refreshMarket")}</span>
        </Button>
      </div>
      <Card id="portfolio-holdings" ref={holdings}>
        <CardHeader className="flex flex-col gap-2 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center min-[400px]:justify-between">
          <CardTitle className="flex items-center gap-1.5">
            {t("inv.holdingsTitle")}
            <InfoHint text="tip.inv.holdingsTitle" />
          </CardTitle>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {(data.portfolio.length > 4 || query) && <input type="search" aria-label={t("shell.search")}
              className="h-11 min-w-[min(100%,9rem)] flex-1 rounded-xl border bg-background px-3 text-sm sm:w-64"
              placeholder={t("shell.search")} value={query} onChange={event => setQuery(event.target.value)} />}
            {narrow && <Select value={sort} onValueChange={setSort}>
                    <SelectTrigger aria-label={t("rev.positions")} className="h-11 min-w-0 w-auto"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="value">{t("inv.col.value")}</SelectItem>
              <SelectItem value="pnl">{t("inv.col.pnl")}</SelectItem>
              <SelectItem value="day">{t("inv.col.day")}</SelectItem>
              <SelectItem value="name">{t("inv.col.security")}</SelectItem>
            </SelectContent>
                  </Select>}
          </div>
        </CardHeader>
        <CardContent className="max-md:px-3">
          {!found.length && <p className="py-3 text-center text-sm text-muted-foreground" role="status">{t("set.nothingFound", { query })}</p>}
          {/* ПК — таблица с сортировкой; телефон — карточки под палец. */}
          {!narrow ? (
            <HoldingsTable
              portfolio={found}
              currency="RUB"
              dayChangeByTicker={dayChangeByTicker}
              expandedTicker={expandedTicker}
              onToggle={onToggle}
              onEdit={onEdit}
              onRemove={(ticker) => void onRemove(ticker)}
            />
          ) : (
          <div className="grid divide-y">
            {mobile.map((position) => (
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
          )}
        </CardContent>
      </Card>
      {historyPanel}
      <PortfolioValueChart portfolio={data.portfolio} history={data.history} currency="RUB" />
    </div>
  );
}
