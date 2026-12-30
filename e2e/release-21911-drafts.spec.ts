import { expect, test, type Page } from "@playwright/test";
import { openSettled, seedExampleData } from "./helpers";

test.beforeEach(async ({ page }) => {
  await seedExampleData(page);
  await openSettled(page, "/");
});

async function createExample(page: Page) {
  await page.keyboard.press("Alt+n");
  await page.locator("#fab-amount").fill("321");
  await page.locator("#fab-description").fill("Проверка повтора");
  await page.getByRole("dialog").getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function findExample(page: Page) {
  await page.keyboard.press("Control+k");
  await page.locator('[aria-controls="command-results"]').fill("Проверка повтора");
  return page.getByRole("option").filter({ hasText: "Проверка повтора" }).first();
}

test("masked search navigates without revealing the amount in an editor", async ({ page }) => {
  await createExample(page);
  const toggle = page.getByTestId("amounts-toggle").filter({ visible: true }).first();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const result = await findExample(page);
  await expect(result).toBeVisible();
  await expect(result).not.toContainText("321");
  await result.click();
  await expect(page.locator("[data-ledger-row]:visible").filter({ hasText: "Проверка повтора" }).first()).toBeVisible();
  await expect(page).not.toHaveURL(/focusTx=/);
  await expect(page.getByRole("dialog")).toBeHidden();
});

for (const submit of [false, true]) {
  test("repeat today preserves an unrelated draft on " + (submit ? "submit" : "cancel"), async ({ page }) => {
    await createExample(page);
    await page.keyboard.press("Alt+n");
    const amount = page.locator("#fab-amount");
    await amount.fill("987");
    await page.keyboard.press("Escape");
    await expect(amount).toBeHidden();
    await (await findExample(page)).click();
    await page.getByRole("button", { name: "Повторить сегодня" }).click();
    await expect(amount).toHaveValue("321");
    if (submit) {
      await page.getByRole("dialog").getByRole("button", { name: "Добавить", exact: true }).click();
    } else await page.keyboard.press("Escape");
    await expect(amount).toBeHidden();
    await page.keyboard.press("Alt+n");
    await expect(amount).toHaveValue("987");
  });
}

test("a failed draft write leaves the form open until a successful retry", async ({ page }) => {
  await page.keyboard.press("Alt+n");
  const amount = page.locator("#fab-amount");
  await amount.fill("876");
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (String(value?.key).includes("personal-extras")) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Test quota", "QuotaExceededError");
      }
      return original.call(this, value, key);
    };
  });
  await page.keyboard.press("Escape");
  await expect(page.getByText("Не удалось сохранить черновик", { exact: false })).toBeVisible();
  await expect(amount).toHaveValue("876");
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await expect(amount).toBeHidden();
  await page.keyboard.press("Alt+n");
  await expect(amount).toHaveValue("876");
});
