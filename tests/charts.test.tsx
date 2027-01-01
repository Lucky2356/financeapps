// @vitest-environment jsdom
import { act, render, waitFor } from "@testing-library/react";
import { setAmountsHidden } from "@/lib/preferences";
import { I18nProvider } from "@/lib/i18n/context";
import { setDisplayLocale } from "@/lib/i18n/display-locale";
import { describe, expect, it } from "vitest";

import { CashflowChart } from "@/components/charts/cashflow-chart";
import { describeChart } from "@/components/charts/describe-chart";
import { ExpenseCategoryChart } from "@/components/charts/expense-category-chart";
import { ForecastBalanceChart } from "@/components/charts/forecast-balance-chart";
import { NetWorthChart } from "@/components/charts/net-worth-chart";
import { PortfolioStructureChart } from "@/components/charts/portfolio-structure-chart";

// Recharts needs a sized container; jsdom reports 0×0, so these are mount smoke
// tests — they guard against import/prop/runtime regressions, not pixel output.
// ResizeObserver is polyfilled in tests/setup.ts.
function chartDescription(container: HTMLElement) {
  const id = container.querySelector('[role="img"]')?.getAttribute("aria-describedby");
  return id ? document.getElementById(id)?.textContent : null;
}

describe("charts render without crashing", () => {
  it("limits spoken history and never formats hidden values", () => {
    const points = Array.from({ length: 1_000 }, (_, i) => i);
    expect(describeChart(false, points, String)).toBe("0. 1 … 997. 998. 999");
    expect(describeChart(false, [], String)).toBeUndefined();
    expect(describeChart(true, points, () => { throw Error("masked"); })).toBeUndefined();
  });

  it.each(["ru", "en"])("describes both series in %s and removes the text when masked", async (locale) => {
    localStorage.setItem("app-locale", locale);
    const { container, unmount } = render(
      <I18nProvider>
        <CashflowChart data={[{ month: "May", income: 321, expense: 123 }]} currency="USD" />
      </I18nProvider>
    );
    const description = () => chartDescription(container);
    try {
      await waitFor(() => expect(description()).toContain(locale === "en" ? "Income" : "Доходы"));
      expect(description()).toMatch(/May.*321.*123/);
      act(() => setAmountsHidden(true));
      expect(description()).toBeNull();
      act(() => setAmountsHidden(false));
      expect(description()).toContain("321");
    } finally {
      unmount();
      setAmountsHidden(false);
      localStorage.removeItem("app-locale");
      setDisplayLocale("ru");
    }
  });

  it("CashflowChart with data and when empty", () => {
    const { container, rerender } = render(
      <CashflowChart
        data={[
          { month: "апр.", income: 200000, expense: 120000 },
          { month: "май", income: 200000, expense: 140000 }
        ]}
      />
    );
    expect(container.querySelector("div")).toBeTruthy();
    rerender(<CashflowChart data={[]} />);
    expect(container.querySelector("div")).toBeTruthy();
  });

  it("ExpenseCategoryChart with data and when empty", () => {
    const { container, rerender } = render(
      <ExpenseCategoryChart
        data={[
          { name: "Еда", value: 12000, fill: "#149365" },
          { name: "Транспорт", value: 4000 }
        ]}
      />
    );
    expect(container.querySelector("div")).toBeTruthy();
    expect(chartDescription(container)).toContain("Еда");
    act(() => setAmountsHidden(true));
    try {
      expect(container.querySelector("[aria-describedby]")).toBeNull();
      expect(container.textContent).not.toMatch(/\d/);
    } finally {
      act(() => setAmountsHidden(false));
    }
    rerender(<ExpenseCategoryChart data={[]} />);
    expect(container.querySelector("div")).toBeTruthy();
  });

  it("NetWorthChart with data", () => {
    const { container } = render(
      <NetWorthChart
        data={[
          { month: "апр.", value: 500000 },
          { month: "май", value: 540000 }
        ]}
      />
    );
    expect(container.querySelector("div")).toBeTruthy();
  });

  it("ForecastBalanceChart with data", () => {
    const { container } = render(
      <ForecastBalanceChart
        data={[
          { date: "2026-06-01", label: "1 июн", balance: 100000, income: 0, expense: 0 },
          { date: "2026-06-02", label: "2 июн", balance: 95000, income: 0, expense: 5000 }
        ]}
      />
    );
    expect(container.querySelector("div")).toBeTruthy();
  });

  it("PortfolioStructureChart with data and when empty", () => {
    const { container, rerender } = render(
      <PortfolioStructureChart
        data={[
          { name: "Технологии", value: 60 },
          { name: "Энергетика", value: 40 }
        ]}
      />
    );
    expect(container.querySelector("div")).toBeTruthy();
    rerender(<PortfolioStructureChart data={[]} />);
    expect(container.querySelector("div")).toBeTruthy();
  });
});
