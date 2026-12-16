import { expect, it } from "vitest";

import { depositToGoal, upsertGoal } from "@/lib/api/local/goals";
import { upsertAccount } from "@/lib/api/local/ledger";
import { createInitialState } from "@/lib/api/local/state";

it("пополнение цели сохраняет движения старше двух тысяч записей", () => {
  const state = createInitialState();
  const account = upsertAccount(state, { name: "Карта", balance: "100" }, "POST");
  const goal = upsertGoal(
    state,
    { title: "Отпуск", targetAmount: "5000", deadline: "2030-01-01" },
    "POST"
  );
  const link = { accountId: account.id, goalId: goal.id };
  state.goalMovements = Array.from({ length: 2000 }, (_, i) => ({
    ...link,
    id: String(i),
    amount: 1,
    date: "2026-01-01"
  }));
  depositToGoal(state, { ...link, amount: "5" });
  expect(state.goalMovements).toHaveLength(2001);
  expect(state.goalMovements.at(-1)?.id).toBe("1999");
});
