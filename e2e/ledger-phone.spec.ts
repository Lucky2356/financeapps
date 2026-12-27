import { expect, test } from "@playwright/test";

import { openSettled, seedExampleData } from "./helpers";

// «Учёт» на телефоне: карточки операций короче, дата дня заметна и прилипает,
// фильтры наверху и с ровным правым краем.

test.describe("карточки и дни", () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

  test("карточка без пустого ряда, кнопки по 40 px, дата — в заголовке дня", async ({ page }) => {
    test.setTimeout(90_000);
    await seedExampleData(page);
    await openSettled(page, "/transactions?period=all");

    const header = page.getByTestId("day-header").first();
    const card = page.getByTestId("day-group").first().getByTestId("tx-card").first();
    await expect(card).toBeVisible();

    const cardBox = (await card.boundingBox())!;
    expect(cardBox.height).toBeLessThanOrEqual(90);
    await card.getByRole("button", { name: "Действия с операцией" }).tap();
    const actions = page.getByRole("dialog");
    await expect(actions).toBeVisible();
    for (const name of [/Фото чека|Есть фото чека/, /^Удалить$/]) {
      const box = (await actions.getByRole("button", { name }).boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(40);
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    await page.keyboard.press("Escape");
    // Дата дня — в заголовке; в карточке под ним её не повторяем.
    const day = (await header.textContent()) ?? "";
    const date = day.match(/\d{2} [а-я]+\.? \d{4}/)?.[0];
    expect(date).toBeTruthy();
    await expect(card).not.toContainText(date!);

    // Заголовок дня — цветом текста и полужирный, не серой подписью.
    const style = await header.evaluate((el) => {
      const s = getComputedStyle(el);
      const muted = document.createElement("span");
      muted.className = "text-muted-foreground";
      document.body.appendChild(muted);
      const mutedColor = getComputedStyle(muted).color;
      muted.remove();
      return { color: s.color, weight: Number(s.fontWeight), mutedColor };
    });
    expect(style.weight).toBeGreaterThanOrEqual(600);
    expect(style.color).not.toBe(style.mutedColor);
  });

  test("заголовок дня прилипает под шапкой, пока листаешь этот день", async ({ page }) => {
    test.setTimeout(90_000);
    await seedExampleData(page);
    await openSettled(page, "/transactions?period=all");

    const header = page.getByTestId("day-header").first();
    const section = page.getByTestId("day-group").first();
    const topBar = await page.locator("header").first().boundingBox();
    const start = (await header.boundingBox())!;
    // Прокрутить так, чтобы день ушёл под шапку наполовину.
    // Мгновенно: у html стоит плавная прокрутка, и замер попал бы в её середину.
    await page.evaluate(
      (y) => window.scrollTo({ top: window.scrollY + y, behavior: "instant" }),
      start.y - topBar!.height + 40
    );
    await page.waitForTimeout(300);
    const stuck = (await header.boundingBox())!;
    const sectionBox = (await section.boundingBox())!;
    expect(sectionBox.y).toBeLessThan(stuck.y);
    expect(Math.abs(stuck.y - topBar!.height)).toBeLessThanOrEqual(2);
  });
});

// Окно приложения на компьютере: 1280 минус полоса прокрутки WebView2.
for (const width of [360, 390, 430, 1265]) {
  test(`${width}px: фильтры в шапке списка, поля выровнены`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await seedExampleData(page);
    await openSettled(page, "/transactions");

    // Фильтры — на своём месте, в шапке карточки списка, под переключателем
    // «Список / Календарь»: отдельной карточкой наверх их не выносить.
    const filters = page.getByTestId("tx-filters");
    const views = page.getByRole("radiogroup", { name: "Вид" });
    expect((await filters.boundingBox())!.y).toBeGreaterThan((await views.boundingBox())!.y);

    // Раскладка на медленной машине может доехать позже открытия экрана
    // (подгрузка карточек выше): замеры повторяются, пока она не устоится.
    if (width < 768) {
      await expect(filters.locator('input[type="date"]').first()).toBeHidden();
      await expect(page.getByTestId("tx-sort")).toBeHidden();
      await filters.locator(".ledger-toggle").click();
      const panel = page.getByTestId("mobile-filters");
      await expect(panel).toBeVisible();
      await expect(panel.getByTestId("tx-sort")).toBeVisible();
      // Compare coordinates after the dialog finishes scaling in.
      await panel.evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((animation) => animation.finished));
      });
      const bounds = await panel.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      const dates = await panel
        .locator("input[type=date]")
        .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect()));
      expect(dates).toHaveLength(2);
      expect(Math.abs(dates[0].width - dates[1].width)).toBeLessThanOrEqual(1);
      expect(dates[0].y).toBe(dates[1].y);
      const right = dates[1].right;
      const category = panel.getByRole("button", { name: "Категория" });
      for (const field of [
        category,
        panel.getByTestId("tx-sort"),
        panel.getByRole("combobox").nth(1)
      ]) {
        const box = await field.boundingBox();
        expect(Math.abs(box!.x + box!.width - right)).toBeLessThanOrEqual(1);
      }
      await category.click();
      await expect(panel.getByTestId("category-filter-menu")).toBeVisible();
      await category.click();
      await panel.getByRole("button", { name: /^Сумма, тег/ }).click();
      await expect(panel.getByTestId("more-filters-panel")).toBeVisible();
      await panel.getByRole("button", { name: "Всё время", exact: true }).click();
      await panel.getByRole("button", { name: /^Показать · \d+/ }).click();
      await expect(panel).toBeHidden();
      await expect(filters.getByRole("button", { name: "Всё время", exact: true })).toBeVisible();
      await expect(page.getByTestId("day-header").first()).toBeInViewport();
      return;
    }
    const desktop = filters.getByTestId("desktop-filters");
    await expect(desktop.getByRole("combobox", { name: "Тип" })).toBeVisible();
    const fields = [
      desktop.getByLabel("С", { exact: true }),
      desktop.getByLabel("По", { exact: true }),
      desktop.getByRole("button", { name: "Категория", exact: true }),
      desktop.getByRole("combobox", { name: "Счет", exact: true }),
      desktop.getByRole("combobox", { name: "Тип", exact: true }),
      desktop.locator("#tx-search"),
      desktop.getByRole("button", { name: "Фильтры", exact: true })
    ];
    await expect(async () => {
      const boxes = await Promise.all(fields.map(async field => (await field.boundingBox())!));
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].x).toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width);
        expect(Math.abs(boxes[i].y - boxes[0].y)).toBeLessThan(2);
        expect(Math.abs(boxes[i].height - boxes[0].height)).toBeLessThan(2);
      }
      expect(Math.abs(boxes[0].width - boxes[1].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(boxes[3].width - boxes[4].width)).toBeLessThanOrEqual(1);
      expect(await desktop.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }).toPass({ timeout: 10_000 });

    // The gear opens from the right edge. Check that the panel is clickable.
    const gearButton = filters.getByRole("button", { name: "Фильтры", exact: true });
    const panel = page.getByTestId("more-filters-panel");
    await expect(async () => {
      await gearButton.evaluate((el) => el.scrollIntoView({ block: "center" }));
      if (!(await panel.isVisible())) await gearButton.click();
      await expect(panel).toBeVisible({ timeout: 2_000 });
      const covered = await panel.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const points = [
          [r.left + 4, r.top + 4],
          [r.right - 4, r.top + 4],
          [r.left + r.width / 2, r.top + Math.min(r.height / 2, 60)]
        ];
        return points
          .map(([x, y]) => [x, y, document.elementFromPoint(x, y)] as const)
          .filter(([, , hit]) => !el.contains(hit))
          .map(
            ([x, y, hit]) =>
              `(${Math.round(x)}, ${Math.round(y)}) — ${hit?.tagName.toLowerCase() ?? "ничего"}.${(hit?.getAttribute("class") ?? "").slice(0, 60)}`
          );
      });
      if (covered.length) await page.keyboard.press("Escape");
      expect(covered).toEqual([]);
    }).toPass({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });
}

test("смена месяца, типа и предварительный подсчёт без изменения списка до применения", async ({
  page
}) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 360, height: 740 });
  await seedExampleData(page);
  await openSettled(page, "/transactions");
  const filters = page.getByTestId("tx-filters");
  const button = (name: string) => filters.getByRole("button", { name, exact: true });
  await expect(page.getByTestId("transfer-pairs")).toHaveCount(0);
  await expect(page).toHaveURL(/from=/);
  const month = new URL(page.url()).searchParams.get("from");
  await button("Предыдущий месяц").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("from")).not.toBe(month);
  await button("Следующий месяц").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("from")).toBe(month);
  await button("Расходы").click();
  await expect(page).toHaveURL(/type=EXPENSE/);
  const initial = page.url();
  await filters.locator(".ledger-toggle").click();
  const panel = page.getByTestId("mobile-filters");
  await panel.getByRole("button", { name: /^Сумма, тег/ }).click();
  await panel.locator("#flt-min").fill("99999999");
  const apply = panel.getByRole("button", { name: "Показать · 0", exact: true });
  await expect(apply).toBeVisible();
  expect(page.url()).toBe(initial);
  await apply.click();
  await expect(page).toHaveURL(/minAmount=99999999/);
  await page.getByTestId("mobile-active-filters").getByRole("button").first().click();
  await expect(page).not.toHaveURL(/minAmount/);
  await expect(page).toHaveURL(/type=EXPENSE/);
  await button("Поиск").click();
  await expect(page.locator("#tx-search")).toBeFocused();
});
