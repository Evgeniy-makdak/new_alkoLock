import type { DashboardCellMerge, DashboardLayoutPreset } from '../types';
import { readDashboardCellMerges } from './dashboardCellMerge';
import {
  readDashboardGridSize,
  type DashboardGridSize,
} from './dashboardGridSize';

/**
 * На бэке `dashboard.definition` — плоский объект:
 * `{ preset: "FIXED"|"CUSTOM", rows, cols, description }`.
 * Legacy: строка-описание; либо `{ description, layout: {…} }` — ещё читаем.
 */
export const EMPTY_DASHBOARD_DESCRIPTION_PLACEHOLDER = '—';

/** Значения preset в API бэка. */
export type BackendDashboardLayoutPreset = 'FIXED' | 'CUSTOM';

/** Дефолт сетки: фиксированная 2×2; CUSTOM (1…6) выбирает пользователь. */
export const DEFAULT_DASHBOARD_LAYOUT_SIZE = {
  preset: 'fixed_2x2' as DashboardLayoutPreset,
  rows: 2,
  cols: 2,
};

export type DashboardDefinitionLayoutSize = {
  preset: DashboardLayoutPreset;
  rows: number;
  cols: number;
  columnWidths?: number[];
  rowHeights?: number[];
  cellMerges?: DashboardCellMerge[];
};

/** Тело definition дашборда для POST/PUT и ответа GET. */
export type DashboardDefinitionPayload = {
  preset: BackendDashboardLayoutPreset;
  rows: number;
  cols: number;
  description: string;
  columnWidths?: number[];
  rowHeights?: number[];
  cellMerges?: DashboardCellMerge[];
};

function clampGridSize(value: unknown, fallback: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(6, n));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** UI preset → бэк FIXED|CUSTOM. */
export function toBackendDashboardPreset(
  preset: DashboardLayoutPreset | string | null | undefined,
): BackendDashboardLayoutPreset {
  const raw = String(preset ?? '')
    .trim()
    .toUpperCase();
  if (raw === 'FIXED' || raw === 'FIXED_2X2') return 'FIXED';
  if (raw === 'CUSTOM') return 'CUSTOM';
  // frontend enum
  if (String(preset ?? '').trim() === 'fixed_2x2') return 'FIXED';
  return 'CUSTOM';
}

/** Бэк FIXED|CUSTOM (и legacy fixed_2x2/custom) → UI preset. */
export function fromBackendDashboardPreset(
  preset: unknown,
): DashboardLayoutPreset {
  const raw = String(preset ?? '')
    .trim()
    .toUpperCase();
  if (raw === 'FIXED' || raw === 'FIXED_2X2') return 'fixed_2x2';
  if (String(preset ?? '').trim() === 'fixed_2x2') return 'fixed_2x2';
  return 'custom';
}

/** Нормализация размера сетки; FIXED → всегда 2×2; без preset → дефолт FIXED. */
export function normalizeDashboardLayoutSize(
  raw: unknown,
): DashboardDefinitionLayoutSize {
  if (!isRecord(raw)) return { ...DEFAULT_DASHBOARD_LAYOUT_SIZE };
  if (raw.preset == null || String(raw.preset).trim() === '') {
    return { ...DEFAULT_DASHBOARD_LAYOUT_SIZE };
  }
  const preset = fromBackendDashboardPreset(raw.preset);
  if (preset === 'fixed_2x2') {
    return { preset, rows: 2, cols: 2 };
  }
  return {
    preset: 'custom',
    rows: clampGridSize(raw.rows, DEFAULT_DASHBOARD_LAYOUT_SIZE.rows),
    cols: clampGridSize(raw.cols, DEFAULT_DASHBOARD_LAYOUT_SIZE.cols),
  };
}

function decodeDescriptionText(text: string): string {
  const trimmed = text.trim();
  if (!trimmed || trimmed === EMPTY_DASHBOARD_DESCRIPTION_PLACEHOLDER) return '';
  return trimmed;
}

/**
 * Разбор definition с бэка: строка | JSON-строка | плоский объект | legacy { layout }.
 */
export function parseDashboardDefinition(raw: unknown): {
  description: string;
  layout: DashboardDefinitionLayoutSize;
  gridSize: DashboardGridSize;
  cellMerges: DashboardCellMerge[];
} {
  if (raw == null) {
    return {
      description: '',
      layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
      gridSize: {},
      cellMerges: [],
    };
  }

  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text || text === EMPTY_DASHBOARD_DESCRIPTION_PLACEHOLDER) {
      return {
        description: '',
        layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
        gridSize: {},
        cellMerges: [],
      };
    }
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        return parseDashboardDefinition(JSON.parse(text) as unknown);
      } catch {
        return {
          description: text,
          layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
          gridSize: {},
          cellMerges: [],
        };
      }
    }
    return {
      description: text,
      layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
      gridSize: {},
      cellMerges: [],
    };
  }

  if (isRecord(raw)) {
    const descriptionRaw = raw.description;
    const description =
      typeof descriptionRaw === 'string'
        ? decodeDescriptionText(descriptionRaw)
        : '';
    // Актуальный контракт: preset/rows/cols на верхнем уровне definition.
    // Legacy: вложенный layout.
    const layoutSource = isRecord(raw.layout) ? raw.layout : raw;
    const layout = normalizeDashboardLayoutSize(layoutSource);
    return {
      description,
      layout,
      gridSize: readDashboardGridSize(raw, layout.rows, layout.cols),
      cellMerges: readDashboardCellMerges(raw, layout.rows, layout.cols),
    };
  }

  return {
    description: '',
    layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
    gridSize: {},
    cellMerges: [],
  };
}

/** description для UI из definition. */
export function decodeDashboardDescription(definition: unknown): string {
  return parseDashboardDefinition(definition).description;
}

/** Текст description → непустая строка для бэка. */
export function encodeDashboardDescription(description: string | null | undefined): string {
  const text = (description ?? '').trim();
  return text || EMPTY_DASHBOARD_DESCRIPTION_PLACEHOLDER;
}

/** Плоский definition для POST/PUT dashboards (preset FIXED|CUSTOM). */
export function buildDashboardDefinitionPayload(
  description: string | null | undefined,
  layout?: DashboardDefinitionLayoutSize | null,
): DashboardDefinitionPayload {
  const size = layout
    ? normalizeDashboardLayoutSize(layout)
    : { ...DEFAULT_DASHBOARD_LAYOUT_SIZE };
  const payload: DashboardDefinitionPayload = {
    preset: toBackendDashboardPreset(size.preset),
    rows: size.rows,
    cols: size.cols,
    description: encodeDashboardDescription(description),
  };
  // Размеры пишем только если их меняли — иначе тело запроса как раньше.
  const gridSize = readDashboardGridSize(layout ?? {}, size.rows, size.cols);
  if (gridSize.columnWidths) payload.columnWidths = gridSize.columnWidths;
  if (gridSize.rowHeights) payload.rowHeights = gridSize.rowHeights;
  const cellMerges = normalizeCellMergesForPayload(layout, size.rows, size.cols);
  if (cellMerges.length) payload.cellMerges = cellMerges;
  return payload;
}

function normalizeCellMergesForPayload(
  layout: DashboardDefinitionLayoutSize | null | undefined,
  rows: number,
  cols: number,
): DashboardCellMerge[] {
  return readDashboardCellMerges(layout ?? {}, rows, cols);
}

/** Убрать размеры из definition, если бэк не принял дополнительные поля. */
export function stripDashboardGridSizeFromDefinition(
  definition: DashboardDefinitionPayload,
): DashboardDefinitionPayload {
  return {
    preset: definition.preset,
    rows: definition.rows,
    cols: definition.cols,
    description: definition.description,
  };
}

export function dashboardDefinitionHasGridSize(definition: DashboardDefinitionPayload): boolean {
  return (
    definition.columnWidths != null ||
    definition.rowHeights != null ||
    definition.cellMerges != null
  );
}
