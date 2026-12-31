// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Свободный лист: строка формулы и переход на другую клетку во время правки.
// Найдено разбором 2.8.3: Enter в строке формулы писал дважды и оставлял
// отметку, из-за которой следующая правка клетки, закрытая нажатием мимо, не
// сохранялась; а нажатие другой клетки возвращало выбор на правленую.

const { posts, page } = vi.hoisted(() => ({
  posts: [] as Array<Record<string, unknown>>,
  // Один и тот же объект на каждую отрисовку — как у настоящего хука, пока
  // данные не перечитаны: лист сбрасывает правки, когда данные сменились.
  page: {
    data: {
      sheets: [],
      sheet: { id: "s1", name: "Расчёты", kind: "free" },
      budget: null,
      free: { rows: 5, cols: 3, cells: [] as { r: number; c: number; input: string }[] }
    },
    ready: true,
    reload: async () => undefined
  }
}));

vi.mock("@/hooks/use-api-page-data", () => ({ useApiPageData: () => page }));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    post: async (_path: string, body: Record<string, unknown>) => {
      posts.push(body);
      return {};
    }
  }
}));

import { FreeSheet } from "@/components/sheet/free-sheet";
import { I18nProvider } from "@/lib/i18n/context";

function cell(address: string) {
  return document.querySelector(`td[data-cell="${address}"]`) as HTMLElement;
}

function writes() {
  return posts.filter((body) => body.action === "setFree");
}

// В jsdom нет PointerEvent — без него у события нажатия нет `button`.
if (!("PointerEvent" in window)) {
  (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = MouseEvent;
}

beforeEach(() => {
  localStorage.setItem("app-locale", "ru");
  posts.length = 0;
});

describe("строка формулы и выбор клетки", () => {
  it("показывает расхождение с 2.19.14 после умножения, не переписывая формулу", () => {
    const input = "=40000000000000+0.1*0.1+0.1*0.1+0.1*0.1-40000000000000";
    page.data.free.cells = [{ r: 0, c: 0, input }];
    try {
      render(<I18nProvider><FreeSheet sheetId="s1" onChanged={() => undefined} /></I18nProvider>);
      fireEvent.click(screen.getByText(/Расхождения в расчётах .*2\.19\.14/));
      expect(screen.getAllByText("A1 · 0.02 → 0.03").some(node => node.closest("details")?.open)).toBe(true);
      expect(writes()).toHaveLength(0);
    } finally {
      page.data.free.cells = [];
    }
  });
  it("сверяет старый код и зависимую формулу при открытии без записи в книгу", () => {
    const cells = ["1E3-20", "20", "=SUM(A1:A2)"].map((input, r) => ({ r, c: 0, input }));
    page.data.free.cells = cells;
    try {
      render(
        <I18nProvider>
          <FreeSheet sheetId="s1" onChanged={() => undefined} />
        </I18nProvider>
      );
      fireEvent.click(screen.getByText(/Расхождения в расчётах/));
      expect(screen.getByText("A1 · 980 → текст")).toBeVisible();
      expect(screen.getByText("A3 · 1000 → 20")).toBeVisible();
      expect(writes()).toHaveLength(0);
    } finally {
      page.data.free.cells = [];
    }
  });
  it.each(["1000000000000000", "1234 5678 9012 3456", "9007199254740993", "9007 1992 5474 0993"])("предупреждает о старой ячейке %s без типа", (input) => {
    render(
      <I18nProvider>
        <FreeSheet sheetId="s1" onChanged={() => undefined} />
      </I18nProvider>
    );
    fireEvent.pointerDown(cell("A1"), { button: 0 });
    const bar = screen.getByTestId("free-formula-bar");
    fireEvent.change(bar, { target: { value: input } });
    fireEvent.keyDown(bar, { key: "Enter" });
    expect(screen.getByText(/Исходный тип ячейки неизвестен/)).toBeVisible();
    if (!input.startsWith("9007")) {
      fireEvent.click(screen.getByRole("button", { name: /Считать числом/ }));
      expect(writes().at(-1)).toMatchObject({ cells: [{ r: 0, c: 0, input: "=" + input }] });
    } else {
      expect(screen.queryByRole("button", { name: /Считать числом/ })).toBeNull();
      expect(screen.getByText(/без потери точности/)).toBeVisible();
    }
  });
  it("предлагает выбор типа, сохраняет его и позволяет отменить", () => {
    render(
      <I18nProvider>
        <FreeSheet sheetId="s1" onChanged={() => undefined} />
      </I18nProvider>
    );
    fireEvent.pointerDown(cell("A1"), { button: 0 });
    const bar = screen.getByTestId("free-formula-bar");
    fireEvent.change(bar, { target: { value: "1E3" } });
    fireEvent.keyDown(bar, { key: "Enter" });
    expect(cell("A1")).toHaveTextContent("1E3");
    fireEvent.click(screen.getByRole("button", { name: /Считать числом/ }));
    expect(writes().at(-1)).toMatchObject({ cells: [{ r: 0, c: 0, input: "=1E3" }] });
    fireEvent.click(screen.getByTestId("free-undo"));
    fireEvent.click(screen.getByRole("button", { name: "Оставить текстом" }));
    expect(writes().at(-1)).toMatchObject({ cells: [{ r: 0, c: 0, input: "'1E3" }] });
    expect(screen.queryByText(/Исходный тип ячейки неизвестен/)).toBeNull();
  });
  it("отмена и повтор работают вместе и новая правка сбрасывает повтор", async () => {
    render(
      <I18nProvider>
        <FreeSheet sheetId="s1" onChanged={() => undefined} />
      </I18nProvider>
    );
    const grid = screen.getByTestId("free-grid");
    const bar = screen.getByTestId("free-formula-bar");
    function type(value: string) {
      fireEvent.pointerDown(cell("A1"), { button: 0 });
      fireEvent.change(bar, { target: { value } });
      fireEvent.keyDown(bar, { key: "Enter" });
    }
    type("=100/3");
    fireEvent.keyDown(grid, { code: "KeyZ", ctrlKey: true });
    expect(cell("A1")).toHaveTextContent("");
    fireEvent.keyDown(grid, { code: "KeyY", ctrlKey: true });
    expect(cell("A1")).toHaveTextContent("33,33");
    fireEvent.click(screen.getByTestId("free-undo"));
    type("10");
    expect(screen.getByTestId("free-redo")).toBeDisabled();
    expect(cell("A1")).toHaveTextContent("10");
  });
  it("Enter в строке формулы пишет один раз, и следующая правка клетки сохраняется", async () => {
    render(
      <I18nProvider>
        <FreeSheet sheetId="s1" onChanged={() => undefined} />
      </I18nProvider>
    );
    fireEvent.pointerDown(cell("A1"), { button: 0 });
    const bar = screen.getByTestId("free-formula-bar");
    await act(async () => {
      bar.focus();
      fireEvent.change(bar, { target: { value: "5" } });
    });
    await act(async () => {
      fireEvent.keyDown(bar, { key: "Enter" });
    });
    expect(writes()).toHaveLength(1);
    expect(screen.getByTestId("free-address")).toHaveTextContent("A2");

    // На A2 — правка в клетке, закрытая нажатием на другую клетку.
    const grid = screen.getByTestId("free-grid");
    await act(async () => {
      fireEvent.keyDown(grid, { key: "7" });
    });
    const editor = screen.getByLabelText("A2", { selector: "input" });
    await act(async () => {
      fireEvent.pointerDown(cell("C3"), { button: 0 });
      fireEvent.blur(editor);
    });
    expect(writes().at(-1)).toMatchObject({ cells: [{ r: 1, c: 0, input: "7" }] });
    // И выбор — там, куда нажали, а не на правленой клетке.
    expect(screen.getByTestId("free-address")).toHaveTextContent("C3");
  });
});
