import type { DashboardLayout } from '../types';

/** Текущий минимум ячейки: пока высоту не меняли, строки остаются как сейчас. */
export const DEFAULT_DASHBOARD_ROW_HEIGHT = 180;
export const MIN_DASHBOARD_ROW_HEIGHT = 1;
export const MAX_DASHBOARD_ROW_HEIGHT = 2000;
export const DEFAULT_DASHBOARD_COLUMN_WEIGHT = 1;
export const MIN_DASHBOARD_COLUMN_WEIGHT = 1;
export const MAX_DASHBOARD_COLUMN_WEIGHT = 1000;
/** Минимальный размер дорожки при перетаскивании границы, px. */
export const MIN_DASHBOARD_TRACK_PX = 96;

const STORAGE_KEY = 'dashboardGridSizes.v1';

export type DashboardGridSize = {
  columnWidths?: number[];
  rowHeights?: number[];
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function readNumberList(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  return raw.map((item) => Number(item));
}

/** Доли ширины столбцов: длина = cols, иначе равные доли. */
export function normalizeDashboardColumnWidths(
  cols: number,
  raw: unknown,
): number[] {
  const safeCols = Math.max(1, Math.min(6, Math.floor(cols) || 1));
  const source = readNumberList(raw) ?? [];
  return Array.from({ length: safeCols }, (_, index) =>
    clampInt(
      source[index],
      MIN_DASHBOARD_COLUMN_WEIGHT,
      MAX_DASHBOARD_COLUMN_WEIGHT,
      DEFAULT_DASHBOARD_COLUMN_WEIGHT,
    ),
  );
}

/** Высоты строк в px: длина = rows, иначе текущие 180. */
export function normalizeDashboardRowHeights(rows: number, raw: unknown): number[] {
  const safeRows = Math.max(1, Math.min(6, Math.floor(rows) || 1));
  const source = readNumberList(raw) ?? [];
  return Array.from({ length: safeRows }, (_, index) =>
    clampInt(
      source[index],
      MIN_DASHBOARD_ROW_HEIGHT,
      MAX_DASHBOARD_ROW_HEIGHT,
      DEFAULT_DASHBOARD_ROW_HEIGHT,
    ),
  );
}

export function isDefaultDashboardColumnWidths(cols: number, widths: unknown): boolean {
  return normalizeDashboardColumnWidths(cols, widths).every(
    (width) => width === DEFAULT_DASHBOARD_COLUMN_WEIGHT,
  );
}

export function isDefaultDashboardRowHeights(rows: number, heights: unknown): boolean {
  if (!Array.isArray(heights) || heights.length === 0) return true;
  return normalizeDashboardRowHeights(rows, heights).every(
    (height) => height === DEFAULT_DASHBOARD_ROW_HEIGHT,
  );
}

export function readDashboardGridSize(raw: unknown, rows: number, cols: number): DashboardGridSize {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const nested =
    record.layout != null && typeof record.layout === 'object' && !Array.isArray(record.layout)
      ? (record.layout as Record<string, unknown>)
      : null;
  const columnSource = record.columnWidths ?? nested?.columnWidths;
  const rowSource = record.rowHeights ?? nested?.rowHeights;
  const size: DashboardGridSize = {};
  if (Array.isArray(columnSource) && !isDefaultDashboardColumnWidths(cols, columnSource)) {
    size.columnWidths = normalizeDashboardColumnWidths(cols, columnSource);
  }
  if (Array.isArray(rowSource) && !isDefaultDashboardRowHeights(rows, rowSource)) {
    size.rowHeights = normalizeDashboardRowHeights(rows, rowSource);
  }
  return size;
}

/** Переносит сохранённые размеры на сетку нового размера, лишнее отбрасывает. */
export function carryDashboardGridSize(
  source: Pick<DashboardLayout, 'columnWidths' | 'rowHeights'> | null | undefined,
  layout: DashboardLayout,
): DashboardLayout {
  const size = readDashboardGridSize(source ?? {}, layout.rows, layout.cols);
  if (!size.columnWidths && !size.rowHeights) {
    const { columnWidths: _columnWidths, rowHeights: _rowHeights, ...rest } = layout;
    return rest;
  }
  return { ...layout, ...size };
}

export function applyDashboardGridSize(
  layout: DashboardLayout,
  size: DashboardGridSize | null | undefined,
): DashboardLayout {
  return carryDashboardGridSize(size, layout);
}

function readStorageMap(): Record<string, DashboardGridSize> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, DashboardGridSize>;
  } catch {
    return {};
  }
}

export function readStoredDashboardGridSize(dashboardId: string): DashboardGridSize | null {
  const stored = readStorageMap()[dashboardId];
  if (!stored) return null;
  return stored;
}

export function writeStoredDashboardGridSize(
  dashboardId: string,
  size: DashboardGridSize | null,
): void {
  try {
    const map = readStorageMap();
    if (!size || (!size.columnWidths && !size.rowHeights)) {
      delete map[dashboardId];
    } else {
      map[dashboardId] = size;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // private mode / quota — размеры останутся хотя бы в текущей сессии
  }
}

export function clearStoredDashboardGridSize(dashboardId: string): void {
  writeStoredDashboardGridSize(dashboardId, null);
}
