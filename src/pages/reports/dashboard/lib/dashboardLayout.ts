import type { DashboardCell, DashboardLayout, DashboardLayoutPreset, DashboardWidgetBinding } from '../types';
import { carryDashboardCellMerges, normalizeDashboardCellMerges } from './dashboardCellMerge';
import { carryDashboardGridSize } from './dashboardGridSize';

function createCellId(): string {
  return `cell-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createEmptyCells(rows: number, cols: number): DashboardCell[] {
  const cells: DashboardCell[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      cells.push({ id: createCellId(), row, col, widget: null });
    }
  }
  return cells;
}

export function createDashboardLayout(
  preset: DashboardLayoutPreset,
  rows = 2,
  cols = 2,
): DashboardLayout {
  const safeRows = Math.max(1, Math.min(6, Math.floor(rows) || 1));
  const safeCols = Math.max(1, Math.min(6, Math.floor(cols) || 1));
  if (preset === 'fixed_2x2') {
    return { preset, rows: 2, cols: 2, cells: createEmptyCells(2, 2) };
  }
  return { preset: 'custom', rows: safeRows, cols: safeCols, cells: createEmptyCells(safeRows, safeCols) };
}

/** Сколько отчётов уже размещено в ячейках сетки. */
export function countDashboardWidgets(layout: DashboardLayout): number {
  return layout.cells.reduce((count, cell) => (cell.widget ? count + 1 : count), 0);
}

/**
 * Можно ли сменить размер сетки, не потеряв уже привязанные отчёты.
 * Новая сетка должна вмещать все текущие виджеты (rows * cols >= число отчётов).
 */
export function canFitDashboardWidgets(
  layout: DashboardLayout,
  nextRows: number,
  nextCols: number,
): boolean {
  const rows = Math.max(1, Math.min(6, Math.floor(nextRows) || 1));
  const cols = Math.max(1, Math.min(6, Math.floor(nextCols) || 1));
  // Без объединений ёмкость прежняя: rows × cols.
  const merges = normalizeDashboardCellMerges(layout.cellMerges, rows, cols);
  const covered = merges.reduce((count, merge) => count + merge.rowSpan * merge.colSpan - 1, 0);
  return countDashboardWidgets(layout) <= rows * cols - covered;
}

/**
 * Пересоздаёт сетку, упаковывая виджеты по порядку ячеек (row → col),
 * как applyLayoutPreference / packWidgetsIntoLayout.
 * Сохранение только по (row,col) при сужении столбцов теряло виджеты из col≥1.
 * Id ячеек с виджетами сохраняем — чтобы не remount’ить карточки отчётов.
 */
export function resizeDashboardLayout(
  layout: DashboardLayout,
  nextRows: number,
  nextCols: number,
  preset: DashboardLayoutPreset = 'custom',
): DashboardLayout {
  const rows = Math.max(1, Math.min(6, Math.floor(nextRows) || 1));
  const cols = Math.max(1, Math.min(6, Math.floor(nextCols) || 1));
  const filled = layout.cells
    .slice()
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .filter((cell) => cell.widget != null);
  const cells: DashboardCell[] = [];
  let widgetIndex = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const source = filled[widgetIndex];
      const widget = source?.widget ?? null;
      if (source) widgetIndex += 1;
      cells.push({
        id: source?.id ?? createCellId(),
        row,
        col,
        widget,
      });
    }
  }
  return carryDashboardCellMerges(
    layout,
    carryDashboardGridSize(layout, { preset, rows, cols, cells }),
  );
}

export function findDashboardCell(layout: DashboardLayout, cellId: string): DashboardCell | undefined {
  return layout.cells.find((cell) => cell.id === cellId);
}


/** Собирает виджеты в сетку заданного размера (порядок — как в cells / слева направо). */
export function packWidgetsIntoLayout(
  widgets: Array<DashboardWidgetBinding | null | undefined>,
  rows: number,
  cols: number,
  preset: DashboardLayoutPreset = 'custom',
): DashboardLayout {
  const filled = widgets.filter((widget): widget is DashboardWidgetBinding => widget != null);
  const base = createDashboardLayout(preset, rows, cols);
  return {
    ...base,
    cells: base.cells.map((cell, index) => ({
      ...cell,
      widget: filled[index] ?? null,
    })),
  };
}
