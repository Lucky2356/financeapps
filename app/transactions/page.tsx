import { Suspense } from "react";

import { AiQuickAdd } from "@/components/ai/ai-quick-add";
import { LoadingCard } from "@/components/loading-card";
import { PageHeader } from "@/components/page-header";
import { LedgerViews } from "@/components/transactions/ledger-views";
import { TransactionManager } from "@/components/transactions/transaction-manager";
import { TransactionsSummary } from "@/components/transactions/transactions-summary";
import { TransactionsAnalytics } from "@/components/transactions/transactions-analytics";
import { TransferPairsCard } from "@/components/transactions/transfer-pairs-card";
import { getTransactionsPageData } from "@/lib/data";
import { ensureFreshServerData } from "@/lib/rendering";

export default async function TransactionsPage() {
  await ensureFreshServerData();
  const data = await getTransactionsPageData({});

  return (
    <div className="page-grid max-md:gap-2">
      <div className="hidden md:block">
        <PageHeader titleKey="page.transactions.title" descriptionKey="page.transactions.desc" />
      </div>
      <div id="ledger-insights" tabIndex={-1} className="ledger-panels grid min-w-0 scroll-mt-20 gap-2 max-md:order-last">
        <TransactionsSummary />
        <TransactionsAnalytics />
      </div>
      <TransferPairsCard />
      <AiQuickAdd />
      <Suspense fallback={<LoadingCard messageKey="loading.transactions" />}>
        <LedgerViews>
          <TransactionManager data={data} />
        </LedgerViews>
      </Suspense>
    </div>
  );
}
