import { reopenPaidMonth } from "./debts";
import { deleteTransaction, restoreTransaction, keepTransferInStep } from "./ledger";
import { transactionRowSchema } from "./schemas";
import type { LocalState } from "./state";
import { apiText } from "@/lib/i18n/api-text";
import { transferKeyOf } from "@/lib/transactions/transfers";
import { sameRow } from "@/lib/sync/row-stamps";

// The merged balance already includes the provisional winner. Undo its
// actual posting first, then apply the chosen row once on the working copy.
export function resolveTransaction(state: LocalState, key: string, value: unknown) {
  if (!key || value === undefined) throw new Error(apiText("api.edit.stale"));
  const old = state.transactions.find((t) => t.id === key);
  const chosen = value == null ? null : transactionRowSchema.parse(value);
  if (chosen && chosen.id !== key) throw new Error(apiText("api.edit.stale"));
  if (chosen && old && sameRow(chosen, old)) return;
  const pair = old && transferKeyOf(old);
  if (pair || (chosen && transferKeyOf(chosen))) {
    if (
      !old ||
      !chosen ||
      !pair ||
      transferKeyOf(chosen) !== pair ||
      old.type !== chosen.type ||
      old.account.id !== chosen.account.id ||
      !state.transactions.some(
        (t) =>
          t.id !== key &&
          transferKeyOf(t) === pair &&
          state.accounts.some((a) => a.id === t.account.id && !a.isArchived)
      )
    )
      throw new Error(apiText("api.edit.stale"));
  }
  if (old) {
    if (!state.accounts.some((a) => a.id === old.account.id && !a.isArchived))
      throw new Error(apiText("api.edit.stale"));
    deleteTransaction(state, key);
    reopenPaidMonth(state, old);
  }
  if (!chosen) return;
  if (chosen.liabilityId && !state.liabilities.some((d) => d.id === chosen.liabilityId))
    throw new Error(apiText("api.edit.stale"));
  restoreTransaction(state, { transaction: chosen });
  if (chosen.photo)
    state.transactions = state.transactions.map((t) =>
      t.id === key ? { ...t, photo: chosen.photo } : t
    );
  if (pair && old) keepTransferInStep(state, old, chosen);
}
