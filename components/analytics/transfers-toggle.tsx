"use client";

import { useI18n } from "@/lib/i18n/context";

// One checkbox, the same wording everywhere it appears. A transfer moves money
// between your own accounts: nothing is earned and nothing is spent, so it is
// left out of the totals unless you ask for it.
export function TransfersToggle({
  checked,
  onChange
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
      <input
        type="checkbox"
        className="size-4 shrink-0 rounded border accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        data-testid="transfers-toggle"
      />
      <span className="sm:hidden" aria-hidden>{t("annual.transfers")}</span>
      <span className="max-sm:sr-only">{t("an.includeTransfers")}</span>
    </label>
  );
}
