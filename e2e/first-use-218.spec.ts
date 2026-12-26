import { expect, test } from "@playwright/test";
for (const width of [360, 1280]) {
  test.describe("first use " + width, () => {
    test.use({ storageState: { cookies: [], origins: [] }, viewport: { width, height: 800 } });
    test("set up, see the first forecast and record a purchase using one category tap", async ({
      page
    }) => {
      test.setTimeout(120000);
      await page.goto("/");
      await page.getByRole("button", { name: "Начать с нуля" }).click();
      const guide = page.getByTestId("setup-guide");
      await expect(guide).toBeInViewport({ timeout: 30000 });
      await expect(guide.getByText("Задайте бюджет")).toHaveCount(0);
      await guide.getByRole("button", { name: "Настроить" }).click();
      const setup = page.getByTestId("accounts-quick-setup");
      await setup.getByLabel("Сколько сейчас на счёте «Карта»").fill("5000");
      await setup.getByLabel("Сколько сейчас на счёте «Наличные»").fill("300");
      await setup.getByRole("button", { name: "Создать (2)" }).click();
      const salary = page.getByTestId("payday");
      await expect(salary).toBeInViewport();
      await salary.getByRole("button", { name: /до зарплаты/ }).click();
      await salary.getByRole("radio", { name: "Каждый день" }).locator("..").click();
      await expect(salary.getByTestId("payday-free")).toHaveText(/5\s?300/);
      await salary.getByRole("button", { expanded: true }).click();
      await page.getByRole("button", { name: "Как посчитано", exact: true }).click();
      await expect(page.getByTestId("capital-details")).toContainText(/5\s?300/);
      await page.getByRole("button", { name: "Как посчитано", exact: true }).click();
      await page.evaluate(() => window.dispatchEvent(new Event("quick-add-open")));
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Сумма").fill("100");
      const chip = dialog.getByTestId("quick-categories").getByRole("button").first();
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(salary.getByTestId("payday-free")).toHaveText(/5\s?200/);
      await guide.getByRole("button", { name: /Бюджет, цели/ }).click();
      await expect(guide.getByText("Задайте бюджет")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      ).toBe(true);
    });
  });
}
