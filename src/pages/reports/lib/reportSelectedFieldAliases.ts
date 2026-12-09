import i18n from 'i18next';

import type { Values } from '@shared/ui/search_multiple_select';

import {
  buildDuplicateColumnKey,
  stripDuplicateColumnSuffix,
} from './reportColumnDuplicate';

import {
  QUALIFIED_LABEL_SEPARATOR,
  ROOT_ENTITY_LABEL_SEPARATOR,
} from './buildReportTableFieldOptions';
import type {
  ReportFieldDefinition,
  ReportSelectedFieldPayload,
} from '../types/reportApiTypes';

/**
 * Backend принимает alias только из букв, цифр и `_`, начиная с буквы.
 * Пробелы, «->» и прочие символы недопустимы.
 */
export function isValidReportFieldAliasForApi(alias: string): boolean {
  const trimmed = alias.trim();
  if (!trimmed) return false;
  return /^[\p{L}][\p{L}\p{N}_]*$/u.test(trimmed);
}

/**
 * Допустимые символы в названии (алиасе) колонки отчёта:
 * буквы (лат./кириллица + ё/Ё), цифры, пробел, нижнее подчёркивание и
 * символы . , ; ( ) - + = [ ] < >.
 */
const REPORT_COLUMN_HEADER_ALLOWED_CHARS = /^[a-zA-Zа-яА-ЯёЁ0-9_.,;()\-+=[\]<> ]*$/;

/** Валидация отображаемого названия (алиаса) колонки отчёта по допустимым символам. */
export function isValidReportColumnHeaderLabel(label: string): boolean {
  const trimmed = label.trim();
  if (!trimmed) return false;
  return REPORT_COLUMN_HEADER_ALLOWED_CHARS.test(trimmed);
}

/**
 * UI → API helper (trim). Для клонов предпочтителен buildCloneReportFieldAlias.
 */
export function encodeReportFieldAliasForApi(displayAlias: string): string {
  return displayAlias.trim();
}

/**
 * Лист fieldName после последней точки: «user.fullName» → «fullName».
 */
export function extractReportFieldNameLeaf(fieldName: string): string {
  const name = fieldName.trim();
  if (!name) return '';
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1) : name;
}

/**
 * Alias клона в POST: только верхний уровень fieldName + «_N»
 * (первый дубль «user.fullName» → «fullName_1»).
 * N = порядковый номер дублирования (uiDupIndex − 1).
 *
 * Для уникальности между разными путями с одним листом см. claimUniqueCloneReportFieldAlias.
 */
export function buildCloneReportFieldAlias(
  fieldName: string,
  cloneSequence: number,
): string | undefined {
  const leaf = extractReportFieldNameLeaf(fieldName);
  if (!leaf || cloneSequence < 1) return undefined;
  return `${leaf}_${cloneSequence}`;
}

/**
 * Уникальный alias клона для POST selectedFields.
 * База — лист_N («fullName_1»). Если он уже занят другим полем
 * (клон initiator.fullName и клон handler.fullName), квалифицируем путём:
 * «handler_fullName_1». Не меняет поведение, пока коллизии нет.
 */
export function claimUniqueCloneReportFieldAlias(
  fieldName: string,
  cloneSequence: number,
  usedAliases: Set<string>,
): string | undefined {
  const primary = buildCloneReportFieldAlias(fieldName, cloneSequence);
  if (!primary) return undefined;

  const tryClaim = (candidate: string): string | undefined => {
    const trimmed = candidate.trim();
    if (!trimmed || usedAliases.has(trimmed)) return undefined;
    if (!isValidReportFieldAliasForApi(trimmed)) return undefined;
    usedAliases.add(trimmed);
    return trimmed;
  };

  const claimedPrimary = tryClaim(primary);
  if (claimedPrimary) return claimedPrimary;

  const pathBase = fieldName
    .trim()
    .replace(/\.+/g, '_')
    .replace(/[^\p{L}\p{N}_]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!pathBase) {
    return tryClaim(`${primary}_x`);
  }

  let n = cloneSequence;
  for (let i = 0; i < 1000; i += 1) {
    const claimed = tryClaim(`${pathBase}_${n}`);
    if (claimed) return claimed;
    n += 1;
  }

  const fallback = `${pathBase}_${cloneSequence}_${usedAliases.size + 1}`;
  return tryClaim(fallback) ?? fallback;
}

/**
 * Alias = подпись как есть (префикс дефолта + хвост rename), без замены пробелов на `_`.
 */
export function encodeReportFieldAliasPreservingDefault(
  displayAlias: string,
  defaultFieldLabel: string,
): string {
  const label = displayAlias.trim();
  const defaultLabel = defaultFieldLabel.trim();
  if (!label) return '';
  if (!defaultLabel || !label.startsWith(defaultLabel)) {
    return encodeReportFieldAliasForApi(label);
  }
  return label;
}

/**
 * API → UI: `_` → пробелы (грид, модалка, карандаш).
 * Пример: «Время_события» → «Время события».
 */
export function decodeReportFieldAliasForUi(apiAlias: string): string {
  const trimmed = apiAlias.trim();
  // Системный постфикс клона «_N» сохраняем подчёркиванием («…Время события_1»),
  // остальные `_` → пробелы.
  const suffixMatch = trimmed.match(/^(.*)_(\d+)$/);
  if (!suffixMatch) return trimmed.replace(/_/g, ' ');
  return `${suffixMatch[1].replace(/_/g, ' ')}_${suffixMatch[2]}`;
}

/** Лист подписи «Сущность -> Поле» / «Сущность · Поле». */
export function extractReportTableFieldLabelLeaf(label: string): string {
  const trimmed = label.trim();
  const sep = trimmed.includes(ROOT_ENTITY_LABEL_SEPARATOR)
    ? ROOT_ENTITY_LABEL_SEPARATOR
    : trimmed.includes(QUALIFIED_LABEL_SEPARATOR)
      ? QUALIFIED_LABEL_SEPARATOR
      : null;
  if (!sep) return trimmed;
  return trimmed.slice(trimmed.lastIndexOf(sep) + sep.length).trim();
}

/**
 * Дефолтный лист подписи как в «Составе колонок» (не сырой fieldDef.label).
 * Для lat/lon UI = «Координаты (широта/долгота)», иначе ложный alias в POST.
 */
export function resolveReportFieldDefaultLabelForAlias(
  emitPath: string,
  fieldDef: ReportFieldDefinition | null | undefined,
): string {
  const leaf = emitPath.includes('.')
    ? emitPath.slice(emitPath.lastIndexOf('.') + 1)
    : emitPath;
  if (leaf === 'latitude') {
    return String(i18n.t('reports.composite.coordinateLatitude'));
  }
  if (leaf === 'longitude') {
    return String(i18n.t('reports.composite.coordinateLongitude'));
  }
  return (fieldDef?.label ?? '').trim() || emitPath;
}

/**
 * Alias в POST:
 * - rename без клона: alias НЕ указываем (подпись пользователя только в label);
 * - клон («field#N»): alias = лист(fieldName)_N (напр. «fullName_1»), label = как в UI.
 */
export function resolveReportFieldAliasForApi(
  _displayLabel: string,
  emitPath: string,
  fieldName: string,
  _defaultFieldLabel: string,
  options?: { isClone?: boolean; cloneSequence?: number },
): string | undefined {
  if (!options?.isClone) return undefined;
  return buildCloneReportFieldAlias(
    fieldName || emitPath,
    options.cloneSequence ?? 0,
  );
}

/**
 * @deprecated Используйте resolveReportFieldAliasForApi.
 */
export function shouldEmitReportFieldAlias(
  displayLabel: string,
  emitPath: string,
  fieldName: string,
  defaultFieldLabel: string,
  options?: { isClone?: boolean; cloneSequence?: number },
): boolean {
  return Boolean(
    resolveReportFieldAliasForApi(
      displayLabel,
      emitPath,
      fieldName,
      defaultFieldLabel,
      options,
    ),
  );
}

/**
 * Подписи колонок для грида по alias из POST.
 * Значения — всегда UI-форма с пробелами; ключи — fieldName и сырой alias ответа.
 *
 * При клонах несколько selectedFields делят один fieldName — НЕ пишем alias на
 * fieldName: иначе оригинал получает подпись клона («Результат_1»).
 */
export function buildReportColumnAliasMap(
  selectedFields: ReportSelectedFieldPayload[] | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  const pathCounts = new Map<string, number>();
  for (const field of selectedFields ?? []) {
    const path = (field.fieldName ?? '').trim();
    if (!path) continue;
    pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1);
  }
  for (const field of selectedFields ?? []) {
    const alias = field.alias?.trim();
    if (!alias) continue;
    const path = (field.fieldName ?? '').trim();
    const uiLabel = decodeReportFieldAliasForUi(alias);
    map.set(alias, uiLabel);
    if (path && (pathCounts.get(path) ?? 0) <= 1) {
      map.set(path, uiLabel);
    }
  }
  return map;
}

/**
 * Подписи «Текущего состава» → columnHeaderLabels для грида (как в UI, с пробелами).
 * Дополнительно индексируем по сырому alias ответа, чтобы заголовок не срывался на `_`.
 */
export function buildReportColumnHeaderLabelsFromComposeFields(
  tableFields: Values,
  selectedFields?: ReportSelectedFieldPayload[],
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const item of tableFields) {
    const path = String(item.value ?? '').trim();
    const label = String(item.label ?? '').trim();
    if (!path || !label) continue;
    labels[path] = label;
  }
  // selectedFields создаются в порядке состава; «#N» — ключ клона, не его позиция.
  const remainingUi = tableFields
    .map((item) => ({
      key: String(item.value ?? '').trim(),
      label: String(item.label ?? '').trim(),
      base: stripDuplicateColumnSuffix(String(item.value ?? '').trim()),
    }))
    .filter((row) => row.key);

  const occurrenceByPath = new Map<string, number>();
  for (const field of selectedFields ?? []) {
    const path = (field.fieldName ?? '').trim();
    if (!path) continue;
    const alias = (field.alias ?? '').trim();
    const occurrence = (occurrenceByPath.get(path) ?? 0) + 1;
    occurrenceByPath.set(path, occurrence);

    const wantKey = occurrence > 1 ? buildDuplicateColumnKey(path, occurrence) : path;
    // Клон (alias вида «…_N») сопоставляем по ключу строки «path#(N+1)», а не по
    // occurrence: при скрытом (исключённом из selectedFields) оригинале occurrence
    // клона = 1 и он матчился на строку оригинала, наследуя его подпись.
    const aliasCloneMatch = alias.match(/_(\d+)$/);
    const aliasCloneSequence = aliasCloneMatch ? Number(aliasCloneMatch[1]) : 0;
    let uiIdx = -1;
    if (aliasCloneSequence >= 1) {
      const aliasKey = buildDuplicateColumnKey(path, aliasCloneSequence + 1);
      uiIdx = remainingUi.findIndex((row) => row.key === aliasKey);
    }
    if (uiIdx < 0) {
      uiIdx = remainingUi.findIndex((row) => row.base === path);
    }
    if (uiIdx < 0) {
      uiIdx = remainingUi.findIndex((row) => row.key === wantKey);
    }
    if (uiIdx < 0) {
      uiIdx = remainingUi.findIndex(
        (row) =>
          row.base === path ||
          row.key === path ||
          row.base === stripDuplicateColumnSuffix(path),
      );
    }
    const uiRow = uiIdx >= 0 ? remainingUi.splice(uiIdx, 1)[0] : undefined;
    if (!alias) continue;
    const uiLabel =
      (uiRow?.label || '').trim() ||
      (uiRow?.key ? (labels[uiRow.key] ?? '').trim() : '') ||
      (labels[wantKey] ?? '').trim() ||
      (labels[path] ?? '').trim() ||
      Object.entries(labels).find(([key]) => key.includes('__composite'))?.[1] ||
      decodeReportFieldAliasForUi(alias);
    labels[alias] = uiLabel;
  }
  return labels;
}

export function resolveReportColumnHeaderLabel(
  columnKey: string,
  columnAliases: Map<string, string>,
  fallbackLabel: string,
): string {
  return columnAliases.get(columnKey) ?? fallbackLabel;
}

/**
 * Ключ колонки в content может быть fieldName или сырым alias ответа.
 * Для локализации type/color и metadata нужен исходный fieldName.
 */
export function resolveReportContentFieldName(
  columnKey: string,
  selectedFields: ReportSelectedFieldPayload[] | undefined,
): string {
  const key = columnKey.trim();
  if (!key || !selectedFields?.length) return key;
  for (const field of selectedFields) {
    const fieldName = (field.fieldName ?? '').trim();
    const alias = (field.alias ?? '').trim();
    if (!fieldName) continue;
    if (fieldName === key || alias === key) return fieldName;
  }
  return key;
}
