import { resolveComposeColumnApiField } from './buildReportSortParam';
import { findReportTableFieldDefinition } from './buildReportTableFieldOptions';
import { isEventsForFrontTypeListAttribute } from './eventsForFrontReportOptions';
import {
  isReportCoordinatesCompositePath,
  expandCoordinatesCompositeFieldPath,
} from './reportCoordinateComposite';
import {
  expandCompositeFieldPath,
  isReportCompositeFieldPath,
  parseCompositePath,
} from './reportEntityCompositeFields';
import {
  getDuplicateColumnIndex,
  stripDuplicateColumnSuffix,
} from './reportColumnDuplicate';
import { reportOutputFunctionKey } from './reportOutputFilterKeys';
import { getPrimaryOutputRowFromList } from './reportOutputRow';

import {
  buildReportLogicConnects,
  reportFilterGroupNumberForRowIndex,
} from './reportFilterGroupNumber';
import { stripMapNavigationFieldsIncompatibleWithGroupBy } from './reportCoordinateMapLink';

import type { ReportComposeGroupRow } from '../types/reportComposeGroup';
import { createReportComposeGroupRow } from '../types/reportComposeGroup';
import type {
  ReportEntityMetadata,
  ReportFieldDefinition,
  ReportFieldOperation,
  ReportGroupByField,
  ReportHavingFilter,
  ReportLogicConnect,
  ReportLogicOperator,
  ReportOutputRow,
  ReportQueryRequest,
  ReportSelectedFieldPayload,
} from '../types/reportApiTypes';
import { resolveReportGroupByFieldNames } from '../types/reportApiTypes';
import type { Values } from '@shared/ui/search_multiple_select';

const AGGREGATION_PREFERENCE = ['COUNT', 'MAX', 'MIN', 'SUM', 'AVG'] as const;

/** Enum aggregation из swagger having (lowercase). */
export const REPORT_HAVING_AGGREGATION_CODES = [
  'none',
  'count',
  'countDistinct',
  'sum',
  'avg',
  'min',
  'max',
] as const;

/** Enum havingMode из swagger. */
export const REPORT_HAVING_MODE_CODES = [
  'max_only',
  'min_only',
  'top_n',
  'above_avg',
  'comparison',
] as const;

/** Enum operator из swagger having. */
export const REPORT_HAVING_OPERATOR_CODES = [
  'eq',
  'ne',
  'isNull',
  'isNotNull',
  'contains',
  'startsWith',
  'endsWith',
  'isEmpty',
  'isNotEmpty',
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
  'after',
  'before',
  'in',
  'notIn',
] as const;

const HAVING_OPERATORS_WITHOUT_VALUES = new Set([
  'isnull',
  'isnotnull',
  'isempty',
  'isnotempty',
]);

function codesToFieldOperations(codes: readonly string[]): ReportFieldOperation[] {
  return codes.map((code) => ({ code, label: code }));
}

function filterHavingOps(list: ReportFieldOperation[] | null | undefined): ReportFieldOperation[] {
  return (list ?? []).filter((item) => item?.code);
}

/**
 * Операторы having:
 * 1) availableHaving.availableHavingOperations
 * 2) availableOperations (legacy)
 * 3) enum swagger
 */
export function getReportHavingOperatorOptions(
  fieldDef: ReportFieldDefinition | null | undefined,
): ReportFieldOperation[] {
  const fromHaving = filterHavingOps(fieldDef?.availableHaving?.availableHavingOperations);
  if (fromHaving.length) return fromHaving;
  const fromLegacy = filterHavingOps(fieldDef?.availableOperations);
  return fromLegacy.length ? fromLegacy : codesToFieldOperations(REPORT_HAVING_OPERATOR_CODES);
}

/**
 * Агрегации having:
 * 1) availableHaving.functions
 * 2) availableFunctions (legacy)
 * 3) enum swagger
 */
export function getReportHavingAggregationOptions(
  fieldDef: ReportFieldDefinition | null | undefined,
): ReportFieldOperation[] {
  const fromHaving = filterHavingOps(fieldDef?.availableHaving?.functions);
  if (fromHaving.length) return fromHaving;
  const fromLegacy = filterHavingOps(fieldDef?.availableFunctions);
  return fromLegacy.length ? fromLegacy : codesToFieldOperations(REPORT_HAVING_AGGREGATION_CODES);
}

/**
 * Режим having:
 * 1) availableHaving.modes
 * 2) enum swagger
 */
export function getReportHavingModeOptions(
  fieldDef: ReportFieldDefinition | null | undefined,
): ReportFieldOperation[] {
  const fromHaving = filterHavingOps(fieldDef?.availableHaving?.modes);
  return fromHaving.length ? fromHaving : codesToFieldOperations(REPORT_HAVING_MODE_CODES);
}

/** Нормализация aggregation → swagger: none|count|countDistinct|sum|avg|min|max */
export function normalizeHavingAggregationForApi(code: string): string | undefined {
  const trimmed = code.trim();
  if (!trimmed) return undefined;
  const key = trimmed.toLowerCase().replace(/[\s-]+/g, '_');
  const compact = key.replace(/_/g, '');
  const aliases: Record<string, string> = {
    none: 'none',
    count: 'count',
    countdistinct: 'countDistinct',
    count_distinct: 'countDistinct',
    sum: 'sum',
    avg: 'avg',
    average: 'avg',
    min: 'min',
    max: 'max',
  };
  return aliases[key] ?? aliases[compact] ?? trimmed.toLowerCase();
}

/** Нормализация havingMode → swagger enum. */
export function normalizeHavingModeForApi(code: string): string | undefined {
  const trimmed = code.trim();
  if (!trimmed) return undefined;
  const key = trimmed.toLowerCase().replace(/[\s-]+/g, '_');
  const aliases: Record<string, string> = {
    max_only: 'max_only',
    min_only: 'min_only',
    mix_only: 'min_only',
    top_n: 'top_n',
    top: 'top_n',
    above_avg: 'above_avg',
    above_average: 'above_avg',
    comparison: 'comparison',
  };
  return aliases[key] ?? key;
}

/** Нормализация operator → lowercase swagger-код. */
export function normalizeHavingOperatorForApi(code: string): string | undefined {
  const trimmed = code.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
  // isNull / startsWith сохраняем camelCase как в swagger
  const aliases: Record<string, string> = {
    eq: 'eq',
    ne: 'ne',
    isnull: 'isNull',
    is_not_null: 'isNotNull',
    isnotnull: 'isNotNull',
    contains: 'contains',
    startswith: 'startsWith',
    starts_with: 'startsWith',
    endswith: 'endsWith',
    ends_with: 'endsWith',
    isempty: 'isEmpty',
    is_empty: 'isEmpty',
    isnotempty: 'isNotEmpty',
    is_not_empty: 'isNotEmpty',
    gt: 'gt',
    gte: 'gte',
    lt: 'lt',
    lte: 'lte',
    between: 'between',
    after: 'after',
    before: 'before',
    in: 'in',
    notin: 'notIn',
    not_in: 'notIn',
  };
  const compact = trimmed.toLowerCase().replace(/[\s_-]+/g, '');
  return aliases[trimmed.toLowerCase()] ?? aliases[compact] ?? lower;
}

export function havingOperatorNeedsValues(operator: string): boolean {
  const normalized = normalizeHavingOperatorForApi(operator);
  if (!normalized) return false;
  return !HAVING_OPERATORS_WITHOUT_VALUES.has(normalized.toLowerCase());
}

/** UI-ключ колонки → все fieldName для groupBy (составная колонка → все её поля). */
export function resolveComposeGroupApiFields(columnKey: string): string[] {
  // Клоны «field#N» → базовый fieldPath (SQL groupBy видит реальное поле).
  const key = stripDuplicateColumnSuffix(String(columnKey ?? '').trim());
  if (!key) return [];
  if (isReportCompositeFieldPath(key)) {
    return expandCompositeFieldPath(key).filter(Boolean);
  }
  return [key];
}

/**
 * alias из selectedFields для groupBy: тот же, что у колонки состава
 * (учёт клонов field#N; предпочтение записи без aggregation).
 */
function resolveGroupByAliasFromSelectedFields(
  apiField: string,
  columnKey: string,
  selectedFields: ReportSelectedFieldPayload[] | undefined,
): string | undefined {
  if (!apiField || !selectedFields?.length) return undefined;
  const matches = selectedFields.filter((field) => field.fieldName?.trim() === apiField);
  if (!matches.length) return undefined;

  const bare = matches.filter((field) => !String(field.aggregation ?? '').trim());
  const pool = bare.length ? bare : matches;
  const dupIndex = getDuplicateColumnIndex(columnKey);
  const picked = pool[Math.max(0, dupIndex - 1)] ?? pool[0];
  // Только реальный alias из selectedFields (без технических grp_*).
  const alias = picked?.alias?.trim();
  return alias || undefined;
}

/** Строки группировки из формы → groupBy в теле POST …/query (объекты GroupBy). */
export function buildComposeGroupParams(
  rows: Pick<ReportComposeGroupRow, 'columnKey' | 'dateTimeFormat'>[],
  selectedFields?: ReportSelectedFieldPayload[],
): ReportGroupByField[] {
  // Ключ: fieldName + индекс клона — иначе timestamp и timestamp#2 схлопываются в один groupBy.
  const seen = new Set<string>();
  const result: ReportGroupByField[] = [];
  const timeZone = resolveBrowserReportTimeZone();

  for (const row of rows) {
    const format = String(row.dateTimeFormat ?? '').trim();
    const dupIndex = getDuplicateColumnIndex(row.columnKey);
    for (const apiField of resolveComposeGroupApiFields(row.columnKey)) {
      if (!apiField) continue;
      const seenKey = `${apiField}\0${dupIndex}`;
      if (seen.has(seenKey)) continue;
      seen.add(seenKey);
      const entry: ReportGroupByField = { fieldName: apiField };
      const alias = resolveGroupByAliasFromSelectedFields(
        apiField,
        row.columnKey,
        selectedFields,
      );
      if (alias) entry.alias = alias;
      if (format) {
        entry.dateTimeFormat = format;
        if (timeZone) entry.timeZone = timeZone;
      }
      result.push(entry);
    }
  }

  return result;
}

/** Копирует alias из selectedFields в groupBy, если он уже есть (без генерации). */
export function syncGroupByAliasesFromSelectedFields(
  groupBy: ReportGroupByField[],
  selectedFields: ReportSelectedFieldPayload[] | undefined,
): ReportGroupByField[] {
  if (!groupBy.length || !selectedFields?.length) return groupBy;
  return groupBy.map((item) => {
    if (item.alias?.trim()) return item;
    const name = item.fieldName?.trim();
    if (!name) return item;
    // Только записи БЕЗ aggregation: иначе fallback на COUNT-клон даёт
    // groupBy.alias = «Пользователь_1» / user_1 → 409 «нельзя в группировке и COUNT».
    const bare = selectedFields.filter(
      (field) =>
        field.fieldName?.trim() === name && !String(field.aggregation ?? '').trim(),
    );
    // 0 bare — не из чего брать; >1 bare (клоны) — alias уже из buildComposeGroupParams.
    if (bare.length !== 1) return item;
    const alias = bare[0]?.alias?.trim();
    return alias ? { ...item, alias } : item;
  });
}

function findComposeGroupColumnKey(apiField: string, columnKeys: Values): string {
  // Без сохранённого выбора — первый матч (оригинал). Точный выбор варианта
  // (клон «field#N») восстанавливается через preferColumnKeys (queryContext).
  for (const item of columnKeys) {
    const key = String(item.value);
    if (resolveComposeColumnApiField(key) === apiField) {
      return key;
    }
  }
  for (const item of columnKeys) {
    const key = String(item.value);
    if (key === apiField) {
      return key;
    }
  }
  return apiField;
}

/** Ключ строки группировки: сохранённый UI-ключ (клон/оригинал), если он в составе, иначе первый матч. */
function resolveGroupColumnKey(
  apiField: string,
  columnKeys: Values,
  preferColumnKeys?: string[],
): string {
  if (preferColumnKeys?.length) {
    const preferred = preferColumnKeys.find(
      (key) =>
        Boolean(key) &&
        columnKeys.some((option) => String(option.value) === key) &&
        resolveComposeColumnApiField(key) === apiField,
    );
    if (preferred) return preferred;
  }
  return findComposeGroupColumnKey(apiField, columnKeys);
}

function havingByPrimaryField(
  having: ReportHavingFilter[] | undefined,
): Map<string, ReportHavingFilter> {
  const map = new Map<string, ReportHavingFilter>();
  for (const item of having ?? []) {
    const key = item.fieldName?.trim();
    if (!key || map.has(key)) continue;
    map.set(key, item);
  }
  return map;
}

function applyHavingToGroupRow(
  row: ReportComposeGroupRow,
  havingItem: ReportHavingFilter | undefined,
): ReportComposeGroupRow {
  if (!havingItem) return row;
  const values: Values = Array.isArray(havingItem.values)
    ? havingItem.values.map((value, index) => ({
        value: value as string | number,
        label: String(value ?? index),
      }))
    : [];
  const aggregationFromPayload = havingItem.aggregation?.trim() ?? '';
  const havingMode = havingItem.havingMode?.trim() ?? '';
  const operator = havingItem.operator?.trim() ?? '';
  // String-сравнение по groupBy уходит в POST без aggregation — при restore из body
  // подставляем countDistinct, чтобы секция «Доп. фильтр» снова показала operator/values.
  const needsUiAggregationFallback =
    !aggregationFromPayload &&
    Boolean(havingMode || operator || values.length);
  return {
    ...row,
    operator,
    havingAggregation: aggregationFromPayload || (needsUiAggregationFallback ? 'countDistinct' : ''),
    havingMode,
    topN: havingItem.topN != null && Number.isFinite(havingItem.topN) ? String(havingItem.topN) : '',
    values,
    // Флаг UI не хранится на бэке — при restore остаётся false.
    autoAggregateRemainingFields: row.autoAggregateRemainingFields ?? false,
  };
}

function findSelectedDateTimeFormat(
  apiField: string,
  selectedFields: ReportSelectedFieldPayload[] | undefined,
): string {
  if (!apiField || !selectedFields?.length) return '';
  const match = selectedFields.find(
    (field) =>
      field.fieldName?.trim() === apiField && Boolean((field.dateTimeFormat ?? '').trim()),
  );
  return (match?.dateTimeFormat ?? '').trim();
}

function findGroupByDateTimeFormat(
  apiField: string,
  groupBy: Array<string | ReportGroupByField> | undefined,
): string {
  if (!apiField || !groupBy?.length) return '';
  for (const item of groupBy) {
    if (typeof item === 'string') continue;
    if ((item.fieldName ?? '').trim() !== apiField) continue;
    return String(item.dateTimeFormat ?? '').trim();
  }
  return '';
}

/** groupBy (+ having) из сформированного отчёта → строки формы (режим редактирования). */
export function parseComposeGroupRowsFromGroupBy(
  groupBy: Array<string | ReportGroupByField> | undefined,
  columnKeys: Values,
  having?: ReportHavingFilter[],
  preferColumnKeys?: string[],
  selectedFields?: ReportSelectedFieldPayload[],
): ReportComposeGroupRow[] {
  const groupByList = resolveReportGroupByFieldNames(groupBy);
  if (!groupByList.length) return [];

  const remaining = new Set(groupByList);
  const rows: ReportComposeGroupRow[] = [];
  const havingMap = havingByPrimaryField(having);

  const compositeColumnKeys = columnKeys
    .map((item) => String(item.value))
    .filter((key) => isReportCompositeFieldPath(key))
    .sort(
      (a, b) => resolveComposeGroupApiFields(b).length - resolveComposeGroupApiFields(a).length,
    );

  for (const columnKey of compositeColumnKeys) {
    const members = resolveComposeGroupApiFields(columnKey);
    if (!members.length || !members.every((member) => remaining.has(member))) continue;
    const primary = members[0];
    const base = applyHavingToGroupRow(
      createReportComposeGroupRow(columnKey),
      havingMap.get(primary),
    );
    rows.push({
      ...base,
      dateTimeFormat:
        findGroupByDateTimeFormat(primary, groupBy) ||
        findSelectedDateTimeFormat(primary, selectedFields),
    });
    for (const member of members) remaining.delete(member);
  }

  for (const apiField of groupByList) {
    if (!remaining.has(apiField)) continue;
    const columnKey = resolveGroupColumnKey(apiField, columnKeys, preferColumnKeys);
    const base = applyHavingToGroupRow(
      createReportComposeGroupRow(columnKey),
      havingMap.get(apiField),
    );
    rows.push({
      ...base,
      dateTimeFormat:
        findGroupByDateTimeFormat(apiField, groupBy) ||
        findSelectedDateTimeFormat(apiField, selectedFields),
    });
    remaining.delete(apiField);
  }

  return rows;
}

/**
 * Нужен ли элемент having в POST.
 * aggregation «none» / пусто = только groupBy, без having.
 * Иначе бэкенд требует havingMode («Поле havingMode обязательно…»).
 */
function rowHasHavingSelections(row: ReportComposeGroupRow): boolean {
  const aggregation = normalizeHavingAggregationForApi(row.havingAggregation);
  if (!aggregation || aggregation === 'none') return false;
  return Boolean(normalizeHavingModeForApi(row.havingMode));
}

/**
 * Маркер целого для having.values: в JSON уходит как N.0 (Double).
 * Jackson кладёт маленькие целые как Integer, а having ждёт Long
 * («тип Integer несовместимо с Long»). Строка тоже отвергается бэком.
 */
const HAVING_LONG_JSON_PREFIX = '__reportHavingLong:';

/** count/sum/avg — порог агрегата, не значение поля из device-events. */
export function isHavingNumericThresholdAggregation(code: string): boolean {
  const aggregation = normalizeHavingAggregationForApi(code);
  return (
    aggregation === 'count' ||
    aggregation === 'countDistinct' ||
    aggregation === 'sum' ||
    aggregation === 'avg'
  );
}

/** endsWith/startsWith/contains — сравнение строки, не Long-порога count/sum. */
export function isStringPatternHavingOperator(operator: string | undefined): boolean {
  const normalized = normalizeHavingOperatorForApi(operator ?? '');
  if (!normalized) return false;
  const key = normalized.toLowerCase();
  return key === 'endswith' || key === 'startswith' || key === 'contains';
}

function resolveFieldHavingStringType(
  fieldDef: ReportFieldDefinition | null | undefined,
): string {
  const fromField = (fieldDef?.type ?? '').trim();
  if (fromField && fromField.toUpperCase() !== 'LONG' && fromField.toUpperCase() !== 'BIGINT') {
    return fromField;
  }
  const fromHaving = (fieldDef?.availableHaving?.type ?? '').trim();
  if (fromHaving && fromHaving.toUpperCase() !== 'LONG' && fromHaving.toUpperCase() !== 'BIGINT') {
    return fromHaving;
  }
  return 'STRING';
}

function resolveHavingValueType(
  fieldDef: ReportFieldDefinition | null | undefined,
  aggregation: string | undefined,
  operator?: string,
): string {
  // Строковый оператор + count/sum → сравниваем значение поля группы (STRING),
  // иначе бэк пытается привести «александр» к Long.
  if (
    isStringPatternHavingOperator(operator) &&
    isHavingNumericThresholdAggregation(aggregation ?? '')
  ) {
    return resolveFieldHavingStringType(fieldDef);
  }
  // count/countDistinct/sum/avg всегда дают Long — важнее availableHaving.type.
  if (isHavingNumericThresholdAggregation(aggregation ?? '')) return 'LONG';
  const fromHaving = (fieldDef?.availableHaving?.type ?? '').trim();
  if (fromHaving) return fromHaving;
  return (fieldDef?.type ?? '').trim();
}

function havingValueTypeNeedsLongWire(type: string): boolean {
  const t = type.toUpperCase();
  return t === 'LONG' || t === 'BIGINT' || t === 'INT64';
}

/**
 * having.values: целые под Long помечаются маркером → serializeReportQueryRequest
 * пишет N.0; дроби и строки (timestamp) без изменений.
 */
export function coerceHavingValueForApi(raw: unknown, valueType = ''): unknown {
  if (raw === '' || raw == null) return raw;
  if (typeof raw === 'boolean') return raw;

  const needsLongWire = havingValueTypeNeedsLongWire(valueType);

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (needsLongWire && Number.isInteger(raw)) {
      return `${HAVING_LONG_JSON_PREFIX}${raw}`;
    }
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed !== '' && /^-?\d+$/.test(trimmed)) {
      if (needsLongWire) return `${HAVING_LONG_JSON_PREFIX}${trimmed}`;
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : raw;
    }
    if (trimmed !== '' && /^-?\d+\.\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : raw;
    }
    return raw;
  }
  return raw;
}

/**
 * JSON тела отчёта: маркеры Long → числовой литерал с .0
 * (Jackson → Double, бэк приводит к Long; Integer/String отвергает).
 */
export function serializeReportQueryRequest(body: ReportQueryRequest): string {
  return JSON.stringify(body).replace(
    new RegExp(`"${HAVING_LONG_JSON_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(-?\\d+)"`, 'g'),
    '$1.0',
  );
}

/**
 * Строки группировки → having в теле POST …/query.
 * Элемент добавляется только если в карточке выбраны параметры having
 * (operator / aggregation / havingMode / topN / values).
 * group — попарно, как у filters: строки 0–1 → 1, 2–3 → 2, …
 * Коды приводятся к enum swagger (aggregation lowercase, havingMode, operator).
 */
export function buildComposeHavingParams(
  rows: ReportComposeGroupRow[],
  columnLabelByKey?: Map<string, string>,
  resolveField?: (columnKey: string) => ReportFieldDefinition | null,
): ReportHavingFilter[] {
  const result: ReportHavingFilter[] = [];

  rows.forEach((row, index) => {
    if (!row.columnKey.trim() || !rowHasHavingSelections(row)) return;
    const apiFields = resolveComposeGroupApiFields(row.columnKey);
    const fieldName = apiFields[0] ?? resolveComposeColumnApiField(row.columnKey);
    if (!fieldName) return;

    const item: ReportHavingFilter = {
      fieldName,
      group: reportFilterGroupNumberForRowIndex(index),
    };

    const aggregation = normalizeHavingAggregationForApi(row.havingAggregation);
    const havingMode = normalizeHavingModeForApi(row.havingMode);
    if (havingMode) item.havingMode = havingMode;

    const fieldDef = resolveField?.(row.columnKey) ?? null;
    const comparisonOperator =
      havingMode === 'comparison' ? normalizeHavingOperatorForApi(row.operator) : undefined;

    // TEXT fullName: допустимы только COUNT / COUNT_DISTINCT (дают Long).
    // endsWith/startsWith/contains — фильтр по ключу groupBy без агрегата в having
    // (иначе max → «недопустим», countDistinct + строка → «не Long»).
    const stringCompareOnGroupKey =
      Boolean(comparisonOperator) &&
      isStringPatternHavingOperator(comparisonOperator) &&
      isHavingNumericThresholdAggregation(aggregation ?? '');

    if (aggregation && !stringCompareOnGroupKey) {
      item.aggregation = aggregation;
    }

    const valueType = stringCompareOnGroupKey
      ? resolveFieldHavingStringType(fieldDef)
      : resolveHavingValueType(fieldDef, aggregation, comparisonOperator);
    if (valueType) item.type = valueType;

    // topN только для havingMode = top_n; всегда integer, не строка
    if (havingMode === 'top_n') {
      const topNRaw = row.topN.trim();
      if (topNRaw !== '') {
        const topN = Number.parseInt(topNRaw, 10);
        if (Number.isFinite(topN)) {
          item.topN = topN;
        }
      }
    }

    // operator + values — только для comparison (не для max_only / top_n / …)
    if (havingMode === 'comparison') {
      if (comparisonOperator) item.operator = comparisonOperator;

      const cleanedValues = row.values
        .map((v) => coerceHavingValueForApi(v.value, valueType))
        .filter((value) => value !== '' && value != null);
      if (cleanedValues.length) {
        item.values = cleanedValues;
      }
    }

    const displayName = columnLabelByKey?.get(row.columnKey);
    if (displayName) item.displayName = displayName;

    result.push(item);
  });

  return result;
}

/**
 * Связи И/ИЛИ между парами having-групп — тот же контракт, что logicConnects у filters.
 * Считаем по числу карточек группировки с выбранным полем.
 */
export function buildComposeHavingConnects(
  rows: ReportComposeGroupRow[],
  logicOperator: ReportLogicOperator,
): ReportLogicConnect[] {
  const activeCount = rows.filter((row) => row.columnKey.trim()).length;
  return buildReportLogicConnects(activeCount, logicOperator);
}

function isColumnGroupableForGroupBy(
  path: string,
  entityMetadata: ReportEntityMetadata,
  outputRows: ReportOutputRow[],
  fieldMap: Map<string, ReportFieldDefinition>,
  tableMetadataByRowId: Record<string, ReportEntityMetadata | null>,
  referenceEntityMetadataByName: Record<string, ReportEntityMetadata | null>,
): boolean {
  if (isReportCoordinatesCompositePath(path)) {
    return expandCoordinatesCompositeFieldPath(path).every((member) => {
      const fieldDef = findReportTableFieldDefinition(
        member,
        entityMetadata,
        outputRows,
        fieldMap,
        tableMetadataByRowId,
        referenceEntityMetadataByName,
      );
      return fieldDef?.groupable === true;
    });
  }

  if (isReportCompositeFieldPath(path)) {
    const parsed = parseCompositePath(path);
    if (!parsed || parsed.kind === 'Coordinates') return false;

    const prefix = parsed.prefix.trim();
    if (!prefix) {
      return entityMetadata.fields.some(
        (field) =>
          field.type === 'ENTITY' &&
          field.groupable &&
          (field.referenceEntity === parsed.kind ||
            (field.referenceEntity === 'Driver' && parsed.kind === 'User')),
      );
    }

    const relationDef = findReportTableFieldDefinition(
      prefix,
      entityMetadata,
      outputRows,
      fieldMap,
      tableMetadataByRowId,
      referenceEntityMetadataByName,
    );
    if (relationDef?.type === 'ENTITY') return relationDef.groupable === true;

    const parentDot = prefix.lastIndexOf('.');
    if (parentDot >= 0) {
      const parentPath = prefix.slice(0, parentDot);
      const parentDef = findReportTableFieldDefinition(
        parentPath,
        entityMetadata,
        outputRows,
        fieldMap,
        tableMetadataByRowId,
        referenceEntityMetadataByName,
      );
      if (parentDef?.type === 'ENTITY') return parentDef.groupable === true;
    }

    return relationDef?.groupable === true;
  }

  const fieldDef = findReportTableFieldDefinition(
    path,
    entityMetadata,
    outputRows,
    fieldMap,
    tableMetadataByRowId,
    referenceEntityMetadataByName,
  );
  if (fieldDef?.groupable === true) return true;

  const dot = path.lastIndexOf('.');
  if (dot > 0) {
    const relationPath = path.slice(0, dot);
    const relationDef = findReportTableFieldDefinition(
      relationPath,
      entityMetadata,
      outputRows,
      fieldMap,
      tableMetadataByRowId,
      referenceEntityMetadataByName,
    );
    if (relationDef?.type === 'ENTITY' && relationDef.groupable) return true;
  }

  return false;
}

/** Колонки «Текущий состав», по которым metadata разрешает groupBy. */
export function buildGroupableColumnOptions(
  columnOptions: Values,
  entityMetadata: ReportEntityMetadata | null | undefined,
  outputRows: ReportOutputRow[],
  fieldMap: Map<string, ReportFieldDefinition>,
  tableMetadataByRowId: Record<string, ReportEntityMetadata | null>,
  referenceEntityMetadataByName: Record<string, ReportEntityMetadata | null>,
): Values {
  if (!entityMetadata) return [];

  return columnOptions.filter((option) => {
    // Клоны «field#N» проверяем на группируемость по базовому полю.
    const path = stripDuplicateColumnSuffix(String(option.value));
    if (!path) return false;

    return isColumnGroupableForGroupBy(
      path,
      entityMetadata,
      outputRows,
      fieldMap,
      tableMetadataByRowId,
      referenceEntityMetadataByName,
    );
  });
}

const NON_MAX_AGGREGATABLE_FIELD_TYPES = new Set([
  'ENUM',
  'BOOLEAN',
  'BOOL',
  'JSON',
  'BLOB',
  'BINARY',
  'VARBINARY',
  'BYTEA',
  'IMAGE',
  'ENTITY',
]);

function normalizeAggregationCode(code: string): string {
  return code.trim().toUpperCase();
}

function isMaxAggregatableReportFieldType(type: string | undefined): boolean {
  if (!type) return true;
  return !NON_MAX_AGGREGATABLE_FIELD_TYPES.has(type.toUpperCase());
}

/**
 * Листья путей без metadata: enum/boolean и др. типы, для которых Hibernate не принимает max().
 * Используется при sanitize без контекста metadata.
 */
const LIKELY_NON_MAX_AGGREGATABLE_LEAVES = new Set([
  'color',
  'type',
  'level',
  'status',
  'state',
  'mode',
  'isActive',
  'active',
  'seen',
  'enabled',
  'disabled',
  'licenseClass',
  'licenseCode',
]);

function isEventsForFrontEnumLikePath(fieldName: string): boolean {
  const trimmed = fieldName.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0) return false;
  const prefix = trimmed.slice(0, dot);
  const leaf = trimmed.slice(dot + 1);
  if (prefix !== 'eventsForFront' && !prefix.endsWith('.eventsForFront')) return false;
  return isEventsForFrontTypeListAttribute(leaf);
}

function isMaxAggregatableReportField(
  fieldName: string,
  fieldDef: ReportFieldDefinition | undefined,
): boolean {
  if (fieldDef?.type) {
    return isMaxAggregatableReportFieldType(fieldDef.type);
  }
  if (isEventsForFrontEnumLikePath(fieldName)) return false;
  const leaf = fieldName.slice(fieldName.lastIndexOf('.') + 1);
  return !LIKELY_NON_MAX_AGGREGATABLE_LEAVES.has(leaf);
}

function collectEntityPrefixesFromGroupBy(groupBy: ReportGroupByField[]): Set<string> {
  const prefixes = new Set<string>();
  for (const field of resolveReportGroupByFieldNames(groupBy)) {
    const dot = field.lastIndexOf('.');
    if (dot > 0) {
      prefixes.add(field.slice(0, dot));
    }
  }
  return prefixes;
}

/**
 * Если в groupBy уже есть поля сущности (vehicleBind.vehicle.*), остальные выбранные поля
 * того же префикса тоже включаем в GROUP BY — иначе Hibernate пытается max(enum) и падает.
 *
 * Поля с aggregation (COUNT и т.п.) — меры, не измерения: в groupBy их не тянем,
 * иначе бэкенд попадает в «aggregate functions are not allowed in GROUP BY»
 * (типичный кейс: группировка по user.firstName при COUNT(user.fullName) в составе).
 */
export function augmentGroupByWithSiblingSelectedFields(
  groupBy: ReportGroupByField[],
  selectedFields: ReportSelectedFieldPayload[],
): ReportGroupByField[] {
  const prefixes = collectEntityPrefixesFromGroupBy(groupBy);
  if (!prefixes.size) return groupBy;

  const groupSet = new Set(resolveReportGroupByFieldNames(groupBy));
  const augmented = [...groupBy];

  for (const field of selectedFields) {
    const name = field.fieldName?.trim();
    if (!name || groupSet.has(name)) continue;
    // Мера (COUNT/SUM/…) не должна попадать в GROUP BY как «сосед» измерения.
    if (String(field.aggregation ?? '').trim()) continue;

    const dot = name.lastIndexOf('.');
    if (dot <= 0) continue;

    const prefix = name.slice(0, dot);
    if (!prefixes.has(prefix)) continue;

    const sibling: ReportGroupByField = { fieldName: name };
    const alias = field.alias?.trim();
    if (alias) sibling.alias = alias;
    augmented.push(sibling);
    groupSet.add(name);
  }

  return augmented;
}

/** Бэкенд отчётов применяет агрегаты в нижнем регистре (count работает, MAX — нет). */
function normalizeAggregationForApi(code: string): string {
  return code.trim().toLowerCase();
}

function pickAggregationForGroupedField(
  fieldDef: ReportFieldDefinition | undefined,
  globalAggregation: string | null,
  fallback: (typeof AGGREGATION_PREFERENCE)[number] = 'COUNT',
): string {
  if (globalAggregation) return globalAggregation;

  const functions = fieldDef?.availableFunctions ?? [];
  const preferredOrder = [
    fallback,
    ...AGGREGATION_PREFERENCE.filter((code) => code !== fallback),
  ] as const;
  for (const preferred of preferredOrder) {
    const hit = functions.find((fn) => normalizeAggregationCode(fn.code) === preferred);
    if (hit?.code) return hit.code;
  }
  if (functions[0]?.code) return functions[0].code;
  if (fieldDef?.aggregation) return fieldDef.aggregation;
  return fallback;
}

function isNestedReportFieldName(fieldName: string): boolean {
  return fieldName.includes('.');
}

/**
 * Дедуп selectedFields: ключ = fieldName + aggregation + alias.
 * Дубли колонок из «Текущего состава» (одно поле с count и без, а также КЛОНЫ с
 * разными алиасами «…_1») остаются отдельными записями — их SQL-колонки различны.
 * groupSet оставлен в сигнатуре — вызывающий код groupBy; на ключ дедупа не влияет.
 */
function dedupeSelectedFieldsByFieldName(
  fields: ReportSelectedFieldPayload[],
  _groupSet: Set<string>,
): ReportSelectedFieldPayload[] {
  const byKey = new Map<string, ReportSelectedFieldPayload>();

  for (const field of fields) {
    const name = field.fieldName?.trim();
    if (!name) continue;

    const key = `${name}:${field.aggregation ?? ''}:${field.alias ?? ''}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, field);
      continue;
    }
    if (!existing.alias && field.alias) {
      byKey.set(key, { ...existing, alias: field.alias });
    }
  }

  return Array.from(byKey.values());
}

function resolveAggregationForGroupedField(
  field: ReportSelectedFieldPayload,
  fieldDef: ReportFieldDefinition | undefined,
  globalAggregation: string | null,
): string {
  const fieldName = field.fieldName ?? '';
  const nested = isNestedReportFieldName(fieldName);

  if (nested) {
    const canMax = isMaxAggregatableReportField(fieldName, fieldDef);
    const maxFallback = canMax ? 'MAX' : 'COUNT';
    const picked = pickAggregationForGroupedField(fieldDef, null, maxFallback);
    if (!canMax && normalizeAggregationCode(picked) === 'MAX') {
      return normalizeAggregationForApi('COUNT');
    }
    return normalizeAggregationForApi(picked);
  }

  if (field.aggregation) {
    return normalizeAggregationForApi(field.aggregation);
  }

  const globalNormalized = globalAggregation
    ? normalizeAggregationForApi(globalAggregation)
    : null;
  return normalizeAggregationForApi(
    pickAggregationForGroupedField(fieldDef, globalNormalized, 'COUNT'),
  );
}

function stripSelectedFieldAggregation(
  field: ReportSelectedFieldPayload,
): ReportSelectedFieldPayload {
  if (!field.aggregation) return field;
  const { aggregation: _removed, ...rest } = field;
  return rest;
}

type ApplyGroupByAggregationContext = {
  metadata: ReportEntityMetadata;
  outputRows: ReportOutputRow[];
  fieldMap: Map<string, ReportFieldDefinition>;
  tableMetadataByRowId: Record<string, ReportEntityMetadata | null>;
  referenceEntityMetadataByName: Record<string, ReportEntityMetadata | null>;
};

function readGlobalAggregationFromOutputRows(outputRows: ReportOutputRow[]): string | null {
  const primaryRow = getPrimaryOutputRowFromList(outputRows);
  const fnPick = primaryRow.filterSelections[reportOutputFunctionKey(primaryRow.id)]?.[0];
  return fnPick?.value != null && fnPick.value !== '' ? String(fnPick.value) : null;
}

/**
 * Опции контрола формата в «Группировке»:
 * - DATETIME → availableDateTimeFormatters (minute|hour|day|month|year);
 * - DATE → availableDateFormatters (day|month|year), если datetime-списка нет.
 * Приоритет у availableDateTimeFormatters, чтобы не смешивать типы на одном поле.
 */
export function getReportDateTimeFormatterOptions(
  fieldDef: ReportFieldDefinition | null | undefined,
): ReportFieldOperation[] {
  const dateTimeList = fieldDef?.availableDateTimeFormatters;
  if (Array.isArray(dateTimeList) && dateTimeList.length) {
    return dateTimeList.filter((op) => String(op?.code ?? '').trim());
  }
  const dateList = fieldDef?.availableDateFormatters;
  if (Array.isArray(dateList) && dateList.length) {
    return dateList.filter((op) => String(op?.code ?? '').trim());
  }
  return [];
}

/** Дефолт формата: `day`, иначе первый из metadata. */
export function resolveDefaultDateTimeFormatCode(
  formatters: ReportFieldOperation[],
): string {
  if (!formatters.length) return '';
  const day = formatters.find(
    (op) => String(op.code ?? '').trim().toLowerCase() === 'day',
  );
  const picked = day ?? formatters[0];
  return picked?.code != null ? String(picked.code).trim() : '';
}

/**
 * То же поле в составе и группировке (клон «field#N» ↔ «field#N»).
 * Нужно для синхронизации dateTimeFormat.
 */
export function reportComposeUiKeysMatchDateTimeField(
  leftKey: string,
  rightKey: string,
): boolean {
  const left = String(leftKey ?? '').trim();
  const right = String(rightKey ?? '').trim();
  if (!left || !right) return false;
  if (left === right) return true;
  return (
    stripDuplicateColumnSuffix(left) === stripDuplicateColumnSuffix(right) &&
    getDuplicateColumnIndex(left) === getDuplicateColumnIndex(right)
  );
}

/**
 * Если у поля есть availableDateTimeFormatters / availableDateFormatters,
 * а в строке формат пуст — подставляем day (или первый code из metadata).
 */
export function ensureComposeGroupRowDateTimeFormats(
  rows: ReportComposeGroupRow[],
  resolveFieldDef: (columnKey: string) => ReportFieldDefinition | null,
): ReportComposeGroupRow[] {
  if (!rows.length) return rows;
  let changed = false;
  const next = rows.map((row) => {
    if ((row.dateTimeFormat ?? '').trim()) return row;
    const code = resolveDefaultDateTimeFormatCode(
      getReportDateTimeFormatterOptions(resolveFieldDef(row.columnKey)),
    );
    if (!code) return row;
    changed = true;
    return { ...row, dateTimeFormat: code };
  });
  return changed ? next : rows;
}

/** IANA TZ браузера (`Europe/Moscow` и т.п.) для selectedFields.timeZone. */
export function resolveBrowserReportTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' ? zone.trim() : '';
  } catch {
    return '';
  }
}

/**
 * Проставляет selectedFields.dateTimeFormat (+ timeZone из браузера) из строк «Группировки»
 * (только поля с выбранным форматом; чужие selectedFields не трогаем).
 * Клоны: формат строки «field#N» → N-е вхождение fieldName в selectedFields.
 */
export function applyDateTimeFormatFromGroupRows(
  body: ReportQueryRequest,
  groupRows: ReportComposeGroupRow[] | undefined,
): ReportQueryRequest {
  if (!groupRows?.length) return body;

  // apiField + 1-based occurrence → format (клон #2 → occurrence 2).
  const formatByOccurrence = new Map<string, string>();
  for (const row of groupRows) {
    const format = String(row.dateTimeFormat ?? '').trim();
    if (!format) continue;
    const occurrence = getDuplicateColumnIndex(row.columnKey);
    for (const apiField of resolveComposeGroupApiFields(row.columnKey)) {
      if (apiField) formatByOccurrence.set(`${apiField}\0${occurrence}`, format);
    }
  }
  if (!formatByOccurrence.size) return body;

  const timeZone = resolveBrowserReportTimeZone();
  const seenByName = new Map<string, number>();

  const selectedFields = (body.selectedFields ?? []).map((field) => {
    const name = field.fieldName?.trim();
    if (!name) return field;
    const occurrence = (seenByName.get(name) ?? 0) + 1;
    seenByName.set(name, occurrence);
    const format = formatByOccurrence.get(`${name}\0${occurrence}`);
    if (!format) return field;
    return {
      ...field,
      dateTimeFormat: format,
      ...(timeZone ? { timeZone } : {}),
    };
  });

  return { ...body, selectedFields };
}

/**
 * Флаг «Автоматически добавлять остальные поля в агрегирующую функцию»:
 * всем selectedFields вне groupBy проставляем aggregation из строки группировки.
 */
export function applyAutoAggregateRemainingFields(
  body: ReportQueryRequest,
  groupRows: ReportComposeGroupRow[],
): ReportQueryRequest {
  const source = groupRows.find((row) => {
    if (!row.autoAggregateRemainingFields) return false;
    const aggregation = normalizeHavingAggregationForApi(row.havingAggregation);
    return Boolean(aggregation && aggregation !== 'none');
  });
  if (!source) return body;

  const aggregation = normalizeAggregationForApi(
    normalizeHavingAggregationForApi(source.havingAggregation) ?? source.havingAggregation,
  );
  if (!aggregation || aggregation === 'none') return body;

  const groupSet = new Set(resolveReportGroupByFieldNames(body.groupBy));
  const selectedFields = (body.selectedFields ?? []).map((field) => {
    const name = field.fieldName?.trim();
    if (!name || groupSet.has(name)) return field;
    return { ...field, aggregation };
  });

  return { ...body, selectedFields };
}

/**
 * При groupBy:
 * — дополняет groupBy соседними полями выбранной сущности;
 * — у полей из groupBy убирает aggregation (они в GROUP BY, не в SELECT agg);
 * — снимает автодобавленный для карты vehicle.registrationNumber
 *   (его нет в «Текущем составе», но inject ломал GROUP BY);
 * — autoAggregateRemainingFields (если включён) проставляет aggregation
 *   остальным столбцам «Текущего состава»; иначе aggregation в selectedFields
 *   задаёт только контрол «Текущий состав таблицы»;
 *   условия агрегации по группам — в having.
 */
export function finalizeReportQueryBodyForGroupBy(
  body: ReportQueryRequest,
  _context?: ApplyGroupByAggregationContext,
  groupRows?: ReportComposeGroupRow[],
): ReportQueryRequest {
  const groupBy = body.groupBy;
  if (!groupBy?.length) return body;

  const groupByNames = resolveReportGroupByFieldNames(groupBy);
  const withoutMapExtras = stripMapNavigationFieldsIncompatibleWithGroupBy(
    body.selectedFields ?? [],
    groupByNames,
  );
  const effectiveGroupBy = augmentGroupByWithSiblingSelectedFields(groupBy, withoutMapExtras);
  const groupSet = new Set(resolveReportGroupByFieldNames(effectiveGroupBy));
  const withAutoAgg = applyAutoAggregateRemainingFields(
    { ...body, groupBy: effectiveGroupBy, selectedFields: withoutMapExtras },
    groupRows ?? [],
  );
  const deduped = dedupeSelectedFieldsByFieldName(withAutoAgg.selectedFields ?? [], groupSet);

  const selectedFields = deduped.map((field) => {
    if (!field.fieldName) return field;
    // Поле в GROUP BY: голую колонку без aggregation оставляем;
    // дубль с aggregation (COUNT и т.п.) из «Текущего состава» не трогаем.
    if (groupSet.has(field.fieldName) && field.aggregation) {
      return field;
    }
    if (groupSet.has(field.fieldName)) {
      return stripSelectedFieldAggregation(field);
    }
    return field;
  });

  const groupByWithAliases = syncGroupByAliasesFromSelectedFields(
    effectiveGroupBy,
    selectedFields,
  );

  const finalized: ReportQueryRequest = {
    ...body,
    groupBy: groupByWithAliases,
    selectedFields,
    ...(body.having?.length ? { having: body.having } : {}),
  };
  // dateTimeFormat на selectedFields — при groupRows; sanitize без rows не затирает.
  return applyDateTimeFormatFromGroupRows(finalized, groupRows);
}

/** @deprecated Используйте finalizeReportQueryBodyForGroupBy */
export function applyGroupByAggregationRules(
  body: ReportQueryRequest,
  context: ApplyGroupByAggregationContext,
): ReportQueryRequest {
  return finalizeReportQueryBodyForGroupBy(body, context);
}
