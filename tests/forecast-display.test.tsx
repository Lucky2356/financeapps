// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ForecastView } from "@/components/forecast/forecast-view";
import { DashboardForecastStrip } from "@/components/dashboard-forecast-strip";
import type { ForecastData } from "@/types/finance";

vi.mock("@/components/charts/lazy", () => ({ ForecastBalanceChart: () => null }));

const stable: ForecastData = {
  source: "database",
  currency: "RUB",
  startingBalance: 1200,
  forecast30dBalance: 1200,
  forecast90dBalance: 1200,
  plannedIncome30d: 0,
  plannedExpense30d: 0,
  plannedIncome90d: 0,
  plannedExpense90d: 0,
  points: [],
  events: [],
  upcomingEvents: [],
  warnings: [{ id: "stable-forecast", title: "Stable", description: "", severity: "INFO" }]
};

it("keeps a quiet forecast compact and never treats an informational message as a risk", () => {
  render(
    <>
      <ForecastView data={stable} />
      <DashboardForecastStrip forecast={stable} />
    </>
  );
  expect(screen.queryByText("Stable")).toBeNull();
  const grid = screen.getByTestId("stat-grid");
  expect(grid).not.toBeVisible();
  expect(within(grid.lastElementChild as HTMLElement).getByText("0")).toBeInTheDocument();
});

it("shows upcoming payments and actual warnings even when the net flow is zero", () => {
  const event = { amount: 100, account: "Card", category: "Other", date: "2026-03-01" };
  render(
    <ForecastView
      data={{
        ...stable,
        plannedIncome30d: 100,
        plannedExpense30d: 100,
        plannedIncome90d: 100,
        plannedExpense90d: 100,
        events: [
          { ...event, id: "1", type: "EXPENSE", title: "Internet" },
          { ...event, id: "2", type: "INCOME", title: "Refund" }
        ],
        warnings: [
          { id: "goal-pressure", title: "Goal pressure", description: "", severity: "WARNING" }
        ]
      }}
    />
  );
  expect(screen.getByText("Internet")).toBeVisible();
  expect(screen.getByText("Refund")).toBeVisible();
  const grid = screen.getByTestId("stat-grid");
  expect(within(grid.lastElementChild as HTMLElement).getByText("1")).toBeVisible();
});
