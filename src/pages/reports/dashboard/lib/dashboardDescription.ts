import type { DashboardLayoutPreset } from '../types';

/**
 * На бэке `dashboard.definition` — объект:
 * `{ description: string, layout: { preset, rows, cols } }`.
 * Раньше definition была строкой «Описание»; JSON-строка/объект тоже поддерживаем при чтении.
 */
export const EMPTY_DASHBOARD_DESCRIPTION_PLACEHOLDER = '—';

/** Дефолт сетки: фиксированная 2×2; custom (1…6) выбирает пользователь. */
export const DEFAULT_DASHBOARD_LAYOUT_SIZE = {
  preset: 'fixed_2x2' as DashboardLayoutPreset,
  rows: 2,
  cols: 2,
};

export type DashboardDefinitionLayoutSize = {
  preset: DashboardLayoutPreset;
  rows: number;
  cols: number;
};

/** Тело definition дашборда (POST/PUT и ответ GET). */
export type DashboardDefinitionPayload = {
  description: string;
  layout: DashboardDefinitionLayoutSize;
};

function clampGridSize(value: unknown, fallback: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(6, n));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** Нормализация layout из бэка; при битых данных — дефолт fixed 2×2. */
export function normalizeDashboardLayoutSize(
  raw: unknown,
): DashboardDefinitionLayoutSize {
  if (!isRecord(raw)) return { ...DEFAULT_DASHBOARD_LAYOUT_SIZE };
  const presetRaw = String(raw.preset ?? '').trim();
  const preset: DashboardLayoutPreset =
    presetRaw === 'fixed_2x2' ? 'fixed_2x2' : 'custom';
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
 * Разбор definition с бэка: строка (legacy) | JSON-строка | объект.
 * layout отсутствует → дефолт fixed 2×2.
 */
export function parseDashboardDefinition(raw: unknown): {
  description: string;
  layout: DashboardDefinitionLayoutSize;
} {
  if (raw == null) {
    return { description: '', layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE } };
  }

  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text || text === EMPTY_DASHBOARD_DESCRIPTION_PLACEHOLDER) {
      return { description: '', layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE } };
    }
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        return parseDashboardDefinition(JSON.parse(text) as unknown);
      } catch {
        return { description: text, layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE } };
      }
    }
    return { description: text, layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE } };
  }

  if (isRecord(raw)) {
    const descriptionRaw = raw.description;
    const description =
      typeof descriptionRaw === 'string'
        ? decodeDescriptionText(descriptionRaw)
        : '';
    return {
      description,
      layout: normalizeDashboardLayoutSize(raw.layout),
    };
  }

  return { description: '', layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE } };
}

/** description для UI из definition (строка/объект). */
export function decodeDashboardDescription(definition: unknown): string {
  return parseDashboardDefinition(definition).description;
}

/** Только текст description → непустая строка для бэка. */
export function encodeDashboardDescription(description: string | null | undefined): string {
  const text = (description ?? '').trim();
  return text || EMPTY_DASHBOARD_DESCRIPTION_PLACEHOLDER;
}

/** Объект definition для POST/PUT dashboards. */
export function buildDashboardDefinitionPayload(
  description: string | null | undefined,
  layout?: DashboardDefinitionLayoutSize | null,
): DashboardDefinitionPayload {
  return {
    description: encodeDashboardDescription(description),
    layout: layout ? normalizeDashboardLayoutSize(layout) : { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
  };
}
