import type {
  DashboardCell,
  DashboardCellMerge,
  DashboardLayout,
  DashboardWidgetBinding,
} from '../types';

const STORAGE_KEY = 'dashboardCellMerges.v1';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function clampIndex(value: unknown, maxExclusive: number): number | null {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0 || n >= maxExclusive) return null;
  return n;
}

function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

function spanOf(cell: DashboardCell | undefined, axis: 'row' | 'col'): number {
  const span = axis === 'row' ? cell?.rowSpan : cell?.colSpan;
  return span != null && span > 1 ? span : 1;
}

/** Оставляет только прямоугольники внутри сетки, без пересечений и без 1×1. */
export function normalizeDashboardCellMerges(
  raw: unknown,
  rows: number,
  cols: number,
): DashboardCellMerge[] {
  if (!Array.isArray(raw) || rows < 1 || cols < 1) return [];
  const occupied = new Set<string>();
  const merges: DashboardCellMerge[] = [];

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const row = clampIndex(item.row, rows);
    const col = clampIndex(item.col, cols);
    const rowSpan = Math.floor(Number(item.rowSpan));
    const colSpan = Math.floor(Number(item.colSpan));
    if (row == null || col == null) continue;
    if (!Number.isFinite(rowSpan) || !Number.isFinite(colSpan)) continue;
    if (rowSpan < 1 || colSpan < 1) continue;
    if (rowSpan === 1 && colSpan === 1) continue;
    if (row + rowSpan > rows || col + colSpan > cols) continue;

    let overlaps = false;
    for (let r = row; r < row + rowSpan && !overlaps; r += 1) {
      for (let c = col; c < col + colSpan; c += 1) {
        if (occupied.has(cellKey(r, c))) {
          overlaps = true;
          break;
        }
      }
    }
    if (overlaps) continue;

    for (let r = row; r < row + rowSpan; r += 1) {
      for (let c = col; c < col + colSpan; c += 1) {
        occupied.add(cellKey(r, c));
      }
    }
    merges.push({ row, col, rowSpan, colSpan });
  }

  return merges.sort((a, b) => a.row - b.row || a.col - b.col);
}

export function readDashboardCellMerges(raw: unknown, rows: number, cols: number): DashboardCellMerge[] {
  if (!isRecord(raw)) return [];
  const nested = isRecord(raw.layout) ? raw.layout : null;
  return normalizeDashboardCellMerges(raw.cellMerges ?? nested?.cellMerges, rows, cols);
}

function findCell(cells: DashboardCell[], row: number, col: number): DashboardCell | undefined {
  return cells.find((cell) => cell.row === row && cell.col === col);
}

/** Снимает объединения, ячейки снова 1×1. Виджеты не трогает. */
export function clearDashboardCellSpans(layout: DashboardLayout): DashboardLayout {
  return {
    ...layout,
    cellMerges: undefined,
    cells: layout.cells.map((cell) => ({
      id: cell.id,
      row: cell.row,
      col: cell.col,
      widget: cell.widget,
    })),
  };
}

function paintMerges(layout: DashboardLayout, merges: DashboardCellMerge[]): DashboardLayout {
  const cells = layout.cells.map((cell) => ({
    id: cell.id,
    row: cell.row,
    col: cell.col,
    widget: cell.widget,
  }));

  for (const merge of merges) {
    const origin = findCell(cells, merge.row, merge.col);
    if (!origin) continue;
    origin.rowSpan = merge.rowSpan;
    origin.colSpan = merge.colSpan;
    for (let row = merge.row; row < merge.row + merge.rowSpan; row += 1) {
      for (let col = merge.col; col < merge.col + merge.colSpan; col += 1) {
        if (row === merge.row && col === merge.col) continue;
        const covered = findCell(cells, row, col);
        if (covered) covered.covered = true;
      }
    }
  }

  return {
    ...layout,
    cellMerges: merges.length ? merges : undefined,
    cells,
  };
}

function visibleCells(layout: DashboardLayout): DashboardCell[] {
  return layout.cells
    .filter((cell) => !cell.covered)
    .slice()
    .sort((a, b) => a.row - b.row || a.col - b.col);
}

/** Сколько ячеек видно: без объединений это rows × cols, как раньше. */
export function countVisibleDashboardCells(layout: DashboardLayout): number {
  return layout.cells.filter((cell) => !cell.covered).length;
}

/**
 * Раскладывает отчёты по видимым ячейкам в прежнем порядке.
 * Без объединений порядок ячеек тот же, что у обычной сетки.
 */
export function packWidgetsIntoVisibleCells(layout: DashboardLayout): DashboardLayout {
  const widgets = layout.cells
    .slice()
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .map((cell) => cell.widget)
    .filter((widget): widget is DashboardWidgetBinding => widget != null);
  const slots = visibleCells(layout);
  const widgetByCellId = new Map<string, DashboardWidgetBinding | null>();
  slots.forEach((cell, index) => {
    widgetByCellId.set(cell.id, widgets[index] ?? null);
  });
  return {
    ...layout,
    cells: layout.cells.map((cell) => ({
      ...cell,
      widget: cell.covered ? null : (widgetByCellId.get(cell.id) ?? null),
    })),
  };
}

/**
 * Накладывает объединения и переносит отчёты в видимые ячейки.
 * Если отчётов больше, чем видимых ячеек, объединения снимаются — отчёты не пропадают.
 */
export function applyDashboardCellMerges(
  layout: DashboardLayout,
  merges: unknown,
): DashboardLayout {
  const normalized = normalizeDashboardCellMerges(merges, layout.rows, layout.cols);
  const widgetCount = layout.cells.reduce((count, cell) => (cell.widget ? count + 1 : count), 0);
  const cleared = clearDashboardCellSpans(layout);
  // Без объединений сетка и порядок отчётов остаются как были.
  if (!normalized.length) return cleared;

  const painted = paintMerges(cleared, normalized);
  if (widgetCount > countVisibleDashboardCells(painted)) {
    return packWidgetsIntoVisibleCells(cleared);
  }
  return packWidgetsIntoVisibleCells(painted);
}

/** Объединения, которые ещё помещаются в сетку нового размера. */
export function carryDashboardCellMerges(
  source: Pick<DashboardLayout, 'cellMerges'> | null | undefined,
  layout: DashboardLayout,
): DashboardLayout {
  return applyDashboardCellMerges(layout, source?.cellMerges ?? []);
}

export function findDashboardCellOrigin(
  layout: DashboardLayout,
  row: number,
  col: number,
): DashboardCell | undefined {
  const direct = findCell(layout.cells, row, col);
  if (direct && !direct.covered) return direct;
  const merge = (layout.cellMerges ?? []).find(
    (item) =>
      row >= item.row &&
      row < item.row + item.rowSpan &&
      col >= item.col &&
      col < item.col + item.colSpan,
  );
  if (!merge) return direct;
  return findCell(layout.cells, merge.row, merge.col);
}

function regionIsPlain(
  layout: DashboardLayout,
  row: number,
  col: number,
  rowSpan: number,
  colSpan: number,
): boolean {
  for (let r = row; r < row + rowSpan; r += 1) {
    for (let c = col; c < col + colSpan; c += 1) {
      const cell = findCell(layout.cells, r, c);
      if (!cell || cell.covered || spanOf(cell, 'row') !== 1 || spanOf(cell, 'col') !== 1) {
        return false;
      }
    }
  }
  return true;
}

function replaceMerge(
  layout: DashboardLayout,
  origin: DashboardCell,
  next: DashboardCellMerge | null,
): DashboardCellMerge[] {
  const rest = (layout.cellMerges ?? []).filter(
    (merge) => !(merge.row === origin.row && merge.col === origin.col),
  );
  return next ? [...rest, next] : rest;
}

/** Расширяет выбранную ячейку на соседний столбец, если соседние ячейки свободны для объединения. */
export function mergeDashboardCellRight(
  layout: DashboardLayout,
  row: number,
  col: number,
): DashboardLayout | null {
  const origin = findDashboardCellOrigin(layout, row, col);
  if (!origin) return null;
  const rowSpan = spanOf(origin, 'row');
  const colSpan = spanOf(origin, 'col');
  const nextCol = origin.col + colSpan;
  if (nextCol >= layout.cols) return null;
  if (!regionIsPlain(layout, origin.row, nextCol, rowSpan, 1)) return null;
  const next = applyDashboardCellMerges(
    layout,
    replaceMerge(layout, origin, {
      row: origin.row,
      col: origin.col,
      rowSpan,
      colSpan: colSpan + 1,
    }),
  );
  if (!next.cellMerges?.some((merge) => merge.row === origin.row && merge.col === origin.col)) {
    return null;
  }
  return next;
}

/** Расширяет выбранную ячейку на соседнюю строку. */
export function mergeDashboardCellDown(
  layout: DashboardLayout,
  row: number,
  col: number,
): DashboardLayout | null {
  const origin = findDashboardCellOrigin(layout, row, col);
  if (!origin) return null;
  const rowSpan = spanOf(origin, 'row');
  const colSpan = spanOf(origin, 'col');
  const nextRow = origin.row + rowSpan;
  if (nextRow >= layout.rows) return null;
  if (!regionIsPlain(layout, nextRow, origin.col, 1, colSpan)) return null;
  const next = applyDashboardCellMerges(
    layout,
    replaceMerge(layout, origin, {
      row: origin.row,
      col: origin.col,
      rowSpan: rowSpan + 1,
      colSpan,
    }),
  );
  if (!next.cellMerges?.some((merge) => merge.row === origin.row && merge.col === origin.col)) {
    return null;
  }
  return next;
}

export function unmergeDashboardCell(
  layout: DashboardLayout,
  row: number,
  col: number,
): DashboardLayout | null {
  const origin = findDashboardCellOrigin(layout, row, col);
  if (!origin) return null;
  if (spanOf(origin, 'row') === 1 && spanOf(origin, 'col') === 1) return null;
  return applyDashboardCellMerges(layout, replaceMerge(layout, origin, null));
}

function readStorageMap(): Record<string, DashboardCellMerge[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return {};
    return parsed as Record<string, DashboardCellMerge[]>;
  } catch {
    return {};
  }
}

export function readStoredDashboardCellMerges(dashboardId: string): DashboardCellMerge[] | null {
  const stored = readStorageMap()[dashboardId];
  return Array.isArray(stored) ? stored : null;
}

export function writeStoredDashboardCellMerges(
  dashboardId: string,
  merges: DashboardCellMerge[] | null | undefined,
): void {
  try {
    const map = readStorageMap();
    if (!merges?.length) delete map[dashboardId];
    else map[dashboardId] = merges;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // private mode / quota — объединения останутся хотя бы в текущей сессии
  }
}

export function clearStoredDashboardCellMerges(dashboardId: string): void {
  writeStoredDashboardCellMerges(dashboardId, null);
}
