import { expect, test } from "@playwright/test";

import { openSettled, seedExampleData } from "./helpers";

// «Можно тратить сегодня» — узкая полоса под сводкой, расчёт раскрывается по
// нажатию. В 2.2.0 она была крупной карточкой в самом верху — владелец счёл
// это некрасивым.

test.use({ viewport: { width: 360, height: 740 } });

test("главная показывает, сколько можно тратить сегодня", async ({ page }) => {
  await seedExampleData(page);
  await openSettled(page, "/");

  const card = page.getByTestId("daily-allowance");
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(
    card
      .getByText(
        /в день до конца месяца|Потрачено .* из |больше, чем позволяет месяц|больше, чем приходится на день/
      )
      .first()
  ).toBeVisible();

  // Дневной бюджет загружается независимо от общей сводки. Только когда
  // пришли данные счетов и расчёт до зарплаты, «Обзор» занимает своё место.
  const payday = page.getByTestId("payday");
  await expect(payday).toBeInViewport({ ratio: 1, timeout: 20_000 });
  await expect(payday.getByTestId("payday-when")).toBeVisible();
  const cardTop = (await card.boundingBox())!.y;
  const paydayBox = (await payday.boundingBox())!;
  const overviewTop = (await page.getByRole("heading", { name: "Обзор" }).first().boundingBox())!.y;
  expect(cardTop).toBeLessThan(paydayBox.y);
  expect(paydayBox.y + paydayBox.height).toBeLessThanOrEqual(overviewTop);
  // Узкая: одна строка, а не карточка на полэкрана.
  expect((await card.boundingBox())!.height).toBeLessThan(90);

  const row = card.getByRole("button", { name: /Можно тратить сегодня/ });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.click();
  await expect(card.getByText("Платежи до конца месяца")).toBeVisible();
  // Итог прошлого месяца — своей строкой между доходами и тратами: остаток
  // или перерасход.
  const terms = await card.locator("dt").allTextContents();
  const carry = terms.findIndex((term) =>
    /^(Остаток с прошлого месяца|Перерасход прошлого месяца)$/.test(term)
  );
  expect(carry).toBeGreaterThan(0);
  expect(terms[carry - 1]).toMatch(/Доходы месяца|Средний доход/);
  expect(terms[carry + 1]).toBe("Уже потрачено");
  const box = (await card.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(360);
});
