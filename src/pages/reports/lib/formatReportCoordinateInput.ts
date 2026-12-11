import {
  REPORT_EMPTY_DISPLAY,
  finalizeReportCellDisplay,
  isReportEmptyValue,
} from './reportDisplayValue';

/** Дробная часть в маске фильтра: до 7 знаков. */
export const REPORT_COORDINATE_FILTER_FRACTION_DIGITS = 7;
/** Отображение в гриде — прежние 5 знаков (не меняем таблицу). */
const DISPLAY_COORDINATE_FRACTION_DIGITS = 5;

/** Широта ±90 → до 2 цифр целой; долгота ±180 → до 3. */
export type ReportCoordinateAxis = 'latitude' | 'longitude' | 'generic';

export function resolveReportCoordinateAxis(fieldName: string): ReportCoordinateAxis {
  const lower = (fieldName ?? '').toLowerCase();
  const leaf = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : lower;
  if (leaf === 'latitude') return 'latitude';
  if (leaf === 'longitude') return 'longitude';
  return 'generic';
}

export function getReportCoordinateMaxIntegerDigits(axis: ReportCoordinateAxis): number {
  return axis === 'latitude' ? 2 : 3;
}

/** Географические пределы (широта ±90, долгота ±180). */
export function getReportCoordinateRange(axis: ReportCoordinateAxis): { min: number; max: number } {
  if (axis === 'latitude') return { min: -90, max: 90 };
  return { min: -180, max: 180 };
}

/** Макс. длина одного поля: «-» + 3 + «.» + 7. */
export const REPORT_COORDINATE_INPUT_MAX_LENGTH =
  1 + 3 + 1 + REPORT_COORDINATE_FILTER_FRACTION_DIGITS;

/** Макс. длина пары «широта:долгота». */
export const REPORT_COORDINATE_PAIR_INPUT_MAX_LENGTH =
  REPORT_COORDINATE_INPUT_MAX_LENGTH + 1 + REPORT_COORDINATE_INPUT_MAX_LENGTH;

/**
 * Маска фильтра: символы 0123456789-; точка подставляется после max целых цифр оси.
 * Дробная — до 7 знаков.
 */
export function formatReportCoordinateInput(
  value: string,
  axis: ReportCoordinateAxis = 'generic',
): string {
  const maxInt = getReportCoordinateMaxIntegerDigits(axis);
  const negative = /^\s*-/.test(value);
  const digits = value.replace(/\D/g, '').slice(0, maxInt + REPORT_COORDINATE_FILTER_FRACTION_DIGITS);

  if (!digits) {
    return negative ? '-' : '';
  }

  const sign = negative ? '-' : '';
  if (digits.length < maxInt) {
    return `${sign}${digits}`;
  }

  if (digits.length === maxInt) {
    return `${sign}${digits}.`;
  }

  const intPart = digits.slice(0, maxInt);
  const fracPart = digits.slice(maxInt, maxInt + REPORT_COORDINATE_FILTER_FRACTION_DIGITS);
  return `${sign}${intPart}.${fracPart}`;
}

/** Синтаксис маски (в т.ч. незавершённый ввод). */
export function isValidReportCoordinateInput(
  value: string,
  axis: ReportCoordinateAxis = 'generic',
): boolean {
  if (!value) return true;
  const maxInt = getReportCoordinateMaxIntegerDigits(axis);
  const pattern = new RegExp(
    `^-?\\d{1,${maxInt}}(\\.\\d{0,${REPORT_COORDINATE_FILTER_FRACTION_DIGITS}})?$|^-$`,
  );
  return pattern.test(value);
}

/** Есть целая часть и хотя бы начата/готова дробная (после авто-точки). */
export function isCompleteReportCoordinate(
  value: string,
  axis: ReportCoordinateAxis = 'generic',
): boolean {
  const maxInt = getReportCoordinateMaxIntegerDigits(axis);
  const pattern = new RegExp(
    `^-?\\d{1,${maxInt}}\\.\\d{1,${REPORT_COORDINATE_FILTER_FRACTION_DIGITS}}$`,
  );
  return pattern.test(value);
}

/**
 * Завершение ввода: дробную часть дополняем нулями до 7; у целой убираем лидирующие нули
 * (оставляя хотя бы одну цифру). Пусто / только «-» → ''.
 */
export function finalizeReportCoordinateInput(
  value: string,
  axis: ReportCoordinateAxis = 'generic',
): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-') return '';

  const negative = trimmed.startsWith('-');
  const maxInt = getReportCoordinateMaxIntegerDigits(axis);
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  let intRaw = digits.slice(0, Math.min(digits.length, maxInt));
  let fracRaw =
    digits.length > maxInt
      ? digits.slice(maxInt, maxInt + REPORT_COORDINATE_FILTER_FRACTION_DIGITS)
      : trimmed.includes('.')
        ? ''
        : '';

  // Если точки ещё не было и цифр меньше maxInt — целая как есть, дробь пустая → нули.
  if (!trimmed.includes('.') && digits.length <= maxInt) {
    intRaw = digits;
    fracRaw = '';
  }

  intRaw = intRaw.replace(/^0+(?=\d)/, '') || '0';
  const frac = fracRaw.padEnd(REPORT_COORDINATE_FILTER_FRACTION_DIGITS, '0');
  const sign = negative ? '-' : '';
  return `${sign}${intRaw}.${frac}`;
}

export function parseReportCoordinateNumber(value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  if (!trimmed || trimmed === '-' || trimmed.endsWith('.')) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function isReportCoordinateInRange(
  value: string,
  axis: ReportCoordinateAxis = 'generic',
): boolean {
  const num = parseReportCoordinateNumber(value);
  if (num == null) return false;
  const { min, max } = getReportCoordinateRange(axis);
  return num >= min && num <= max;
}

/**
 * Значение фильтра после завершения ввода: финализировано и в диапазоне оси.
 * Пустая строка — «ещё нет значения» (не ошибка формата).
 */
export function isAcceptableReportCoordinateFilterValue(
  value: string,
  axis: ReportCoordinateAxis = 'generic',
): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed === '-') return false;
  const finalized = finalizeReportCoordinateInput(trimmed, axis);
  if (!finalized) return false;
  return isReportCoordinateInRange(finalized, axis);
}

/** Для between: оба числа валидны и end > start. */
export function isValidReportCoordinateBetweenRange(
  startRaw: string,
  endRaw: string,
  axis: ReportCoordinateAxis = 'generic',
): boolean {
  const start = finalizeReportCoordinateInput(startRaw, axis);
  const end = finalizeReportCoordinateInput(endRaw, axis);
  if (!start || !end) return false;
  if (!isReportCoordinateInRange(start, axis) || !isReportCoordinateInRange(end, axis)) {
    return false;
  }
  const a = parseReportCoordinateNumber(start);
  const b = parseReportCoordinateNumber(end);
  if (a == null || b == null) return false;
  return b > a;
}

function tryParseTwoPartCoordinatePaste(
  value: string,
): { latPart: string; lonPart: string } | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const normalized = trimmed.replace(/,/g, '.');

  const separatorIndex = normalized.search(/[:;]/);
  if (separatorIndex >= 0) {
    return {
      latPart: normalized.slice(0, separatorIndex).trim(),
      lonPart: normalized.slice(separatorIndex + 1).trim(),
    };
  }

  const spaceParts = normalized.split(/\s+/).filter(Boolean);
  if (spaceParts.length >= 2) {
    return { latPart: spaceParts[0], lonPart: spaceParts[1] };
  }

  return null;
}

function formatCoordinatePairParts(latPart: string, lonPart: string): string {
  const lat = latPart ? formatReportCoordinateInput(latPart, 'latitude') : '';
  const lon = lonPart ? formatReportCoordinateInput(lonPart, 'longitude') : '';
  if (!lat && !lon) return '';
  if (!lon) return lat;
  if (!lat) return lon;
  return `${lat}:${lon}`;
}

/**
 * Маска пары: широта (2+7) : долгота (3+7); «:» / вставка с пробелом/; .
 */
export function formatReportCoordinatePairInput(value: string): string {
  if (!value.trim()) return '';

  const twoPart = tryParseTwoPartCoordinatePaste(value);
  if (twoPart) {
    return formatCoordinatePairParts(twoPart.latPart, twoPart.lonPart);
  }

  const negativeLat = /^\s*-/.test(value);
  // Поток цифр: сначала широта (2+7), затем долгота (3+7); минус только у широты из leading.
  const maxLat = getReportCoordinateMaxIntegerDigits('latitude') + REPORT_COORDINATE_FILTER_FRACTION_DIGITS;
  const maxLon = getReportCoordinateMaxIntegerDigits('longitude') + REPORT_COORDINATE_FILTER_FRACTION_DIGITS;
  const allDigits = value.replace(/\D/g, '').slice(0, maxLat + maxLon);
  const latDigits = allDigits.slice(0, maxLat);
  const lonDigits = allDigits.slice(maxLat);

  const lat = latDigits
    ? formatReportCoordinateInput(`${negativeLat ? '-' : ''}${latDigits}`, 'latitude')
    : negativeLat
      ? '-'
      : '';
  if (!lonDigits) return lat;

  const lon = formatReportCoordinateInput(lonDigits, 'longitude');
  return lat ? `${lat}:${lon}` : lon;
}

export function isValidReportCoordinatePairInput(value: string): boolean {
  if (!value) return true;
  const normalized = value.replace(';', ':');
  if (!normalized.includes(':')) {
    return isValidReportCoordinateInput(normalized, 'latitude');
  }
  const [lat, lon = ''] = normalized.split(':');
  return (
    isValidReportCoordinateInput(lat, 'latitude') &&
    isValidReportCoordinateInput(lon, 'longitude')
  );
}

export function isCompleteReportCoordinatePair(value: string): boolean {
  const normalized = value.replace(';', ':');
  if (!normalized.includes(':')) return false;
  const [lat, lon = ''] = normalized.split(':');
  return (
    isCompleteReportCoordinate(lat, 'latitude') &&
    isCompleteReportCoordinate(lon, 'longitude')
  );
}

export function finalizeReportCoordinatePairInput(value: string): string {
  const normalized = value.replace(';', ':').trim();
  if (!normalized) return '';
  if (!normalized.includes(':')) {
    return finalizeReportCoordinateInput(normalized, 'latitude');
  }
  const [latRaw, lonRaw = ''] = normalized.split(':');
  const lat = finalizeReportCoordinateInput(latRaw, 'latitude');
  const lon = finalizeReportCoordinateInput(lonRaw, 'longitude');
  if (!lat && !lon) return '';
  if (!lon) return lat;
  if (!lat) return lon;
  return `${lat}:${lon}`;
}

export function isAcceptableReportCoordinatePairFilterValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  const finalized = finalizeReportCoordinatePairInput(trimmed);
  if (!finalized.includes(':')) return false;
  const [lat, lon = ''] = finalized.split(':');
  return (
    Boolean(lat) &&
    Boolean(lon) &&
    isReportCoordinateInRange(lat, 'latitude') &&
    isReportCoordinateInRange(lon, 'longitude')
  );
}

export function truncateReportCoordinateDecimals(
  num: number,
  fractionDigits: number = DISPLAY_COORDINATE_FRACTION_DIGITS,
): number {
  const sign = num < 0 ? -1 : 1;
  const abs = Math.abs(num);
  const factor = 10 ** fractionDigits;
  return (sign * Math.trunc(abs * factor)) / factor;
}

/** Нормализует строку координаты для хранения в фильтре (обрезка дробной части). */
export function normalizeReportCoordinateString(value: string): string | null {
  const trimmed = value.trim().replace(',', '.');
  if (!trimmed) return null;

  const finalized = finalizeReportCoordinateInput(trimmed, 'generic');
  if (!finalized) return null;
  return finalized;
}

export function normalizeReportCoordinateFilterValue(value: unknown): number | null {
  if (value == null || value === '') return null;

  if (typeof value === 'number' && Number.isFinite(value)) {
    return truncateReportCoordinateDecimals(value);
  }

  const str = normalizeReportCoordinateString(String(value));
  if (str == null || str.endsWith('.')) return null;

  const parsed = parseFloat(str);
  return Number.isFinite(parsed) ? truncateReportCoordinateDecimals(parsed) : null;
}

/** Отображение координаты в таблице (до 5 знаков после точки, без лишних нулей). */
export function formatReportCoordinateDisplay(value: unknown): string {
  const num =
    typeof value === 'number'
      ? value
      : normalizeReportCoordinateFilterValue(value) ??
        parseFloat(String(value).trim().replace(',', '.'));

  if (!Number.isFinite(num)) {
    if (isReportEmptyValue(value)) return REPORT_EMPTY_DISPLAY;
    return finalizeReportCellDisplay(String(value));
  }

  const truncated = truncateReportCoordinateDecimals(num);
  const fixed = truncated.toFixed(DISPLAY_COORDINATE_FRACTION_DIGITS);
  return fixed.replace(/\.?0+$/, '') || '0';
}
