"use client";

// «Список / Календарь» в «Учёте». Выбор — в адресе (?view=calendar): кнопка
// «назад» возвращает к тому виду, где был человек, а ссылку на календарь
// можно открыть сразу.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { TransactionsSummary } from "@/components/transactions/transactions-summary";
import { TransactionsAnalytics } from "@/components/transactions/transactions-analytics";
import { TransactionsCalendar } from "@/components/transactions/transactions-calendar";
import { Segmented } from "@/components/ui/segmented";
import { useI18n } from "@/lib/i18n/context";

type View = "list" | "calendar" | "summary";

export function LedgerViews({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get("view");
  const view: View = current === "summary" || current === "calendar" ? current : "list";

  function choose(next: View) {
    const query = new URLSearchParams(params.toString());
    if (next !== "list") query.set("view", next);
    else query.delete("view");
    const suffix = query.toString();
    router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  }

  return (
    <div className="space-y-2 md:space-y-4">
      <Segmented
        ariaLabel={t("cal.view")}
        className="w-full sm:max-w-sm"
        value={view}
        onChange={choose}
        options={[
          { value: "list", label: t("cal.list") },
          { value: "calendar", label: t("cal.calendar") },
          { value: "summary", label: t("ux.brief") }
        ]}
      />
      {view === "summary" ? (
        <div className="grid gap-4">
          <TransactionsSummary />
          <TransactionsAnalytics />
        </div>
      ) : view === "calendar" ? <TransactionsCalendar /> : children}
    </div>
  );
}
