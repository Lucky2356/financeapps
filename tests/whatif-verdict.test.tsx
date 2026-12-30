// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { WhatIfScreen } from "@/components/whatif/what-if-screen";

const data = {
  currency: "RUB",
  liquid: 70000,
  savings: 0,
  avgIncome: 20000,
  avgExpense: 10000,
  debtPayments: 0,
  debtSchedule: [{ offset: 0, amount: 0 }, { offset: 1, amount: 30000 }, { offset: 11, amount: 0 }],
  cushionTarget: 3,
  goals: []
};
vi.mock("@/hooks/use-api-page-data", () => ({
  useApiPageData: () => ({ data, ready: true, failed: false })
}));

it("does not reassure a cash buyer when a future payment causes a shortfall", () => {
  const { container } = render(<WhatIfScreen />);
  fireEvent.change(container.querySelector("#wi-amount")!, { target: { value: "30000" } });
  const verdict = screen.getByTestId("what-if-verdict");
  expect(verdict.getAttribute("data-verdict")).toBe("danger");
  expect(verdict.textContent).toContain("Сейчас не стоит");
  expect(verdict.textContent).not.toContain("На покупку хватает");
});
