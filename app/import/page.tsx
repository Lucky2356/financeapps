"use client";

import { ImportExportPanel } from "@/components/import/import-export-panel";
import { useI18n } from "@/lib/i18n/context";
import type { ImportPageData } from "@/lib/data";

export default function ImportPage() {
  const { t } = useI18n();
  return (
    <div className="page-grid">
      <h1 className="hidden text-xl font-semibold md:block">{t("nav.import")}</h1>
      <ImportExportPanel data={{ source: "database", accounts: [], categories: [] } as ImportPageData}
        transactions={[]} />
    </div>
  );
}
