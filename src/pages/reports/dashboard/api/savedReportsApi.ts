import axios from 'axios';

import {
  deleteQuery,
  getApiUrl,
  getQuery,
  putQuery,
  returnHeaders,
  viewResErrors,
} from '@shared/api/baseQueryTypes';
import type { AppAxiosResponse } from '@shared/api/baseQueryTypes';
import { appStore } from '@shared/model/app_store/AppStore';
import { DateUtils } from '@shared/utils/DateUtils';
import { Formatters } from '@shared/utils/formatters';

import {
  finalizeReportQueryBodyForGroupBy,
  serializeReportQueryRequest,
} from '../../lib/buildReportGroupParam';
import {
  expandCompositeSelectedFields,
  isReportCompositeFieldPath,
} from '../../lib/reportEntityCompositeFields';
import type { ReportQueryRequest } from '../../types/reportApiTypes';
import type {
  ReportDashboardAllotmentDefinition,
  ReportDashboardAllotmentReport,
  SavedReportWriteBody,
} from '../types';

/** Текущий филиал → &all.branch.id.in=… для списка сохранённых отчётов дашборда. */
function currentBranchFilterQuery(): string {
  const branchId = Number(appStore.getState().selectedBranchState?.id);
  if (!Number.isFinite(branchId)) return '';
  return `&all.branch.id.in=${branchId}`;
}

function unwrap<T>(res: {
  data: T | null;
  isError?: boolean;
  message?: string;
  detail?: string;
}): T {
  if (res.isError || res.data == null) {
    // detail содержит человекочитаемый текст («уже существует»), message часто error.http.400
    throw new Error(res.detail || res.message || 'saved reports request failed');
  }
  return res.data;
}

export function sanitizeDefinition(
  body: ReportDashboardAllotmentDefinition,
): ReportDashboardAllotmentDefinition {
  const selectedFields = expandCompositeSelectedFields(body.selectedFields ?? []).filter(
    (field) => field.fieldName && !isReportCompositeFieldPath(field.fieldName),
  );
  const sanitized = finalizeReportQueryBodyForGroupBy({
    ...body,
    selectedFields,
  }) as ReportDashboardAllotmentDefinition;
  // pageableDto обязателен для PUT; sort не должен быть null.
  sanitized.pageableDto = body.pageableDto
    ? {
        limit: body.pageableDto.limit ?? 25,
        offset: body.pageableDto.offset ?? 0,
        sort: Array.isArray(body.pageableDto.sort) ? body.pageableDto.sort : [],
      }
    : { limit: 25, offset: 0, sort: [] };
  // entityName должен остаться в definition (PUT сверяет с сущностью отчёта).
  const entityName = (body.entityName ?? '').trim();
  if (entityName) {
    sanitized.entityName = entityName;
  }
  return sanitized;
}

async function postRawJson<T>(url: string, payload: string): Promise<AppAxiosResponse<T>> {
  const requestUrl = `${getApiUrl()}${url}`;
  try {
    const res = await axios.post<T>(requestUrl, payload, {
      headers: {
        ...returnHeaders(),
        'Content-Type': 'application/json',
      },
      transformRequest: [(data) => data],
    });
    return res as AppAxiosResponse<T>;
  } catch (e) {
    return viewResErrors<T>(e as Parameters<typeof viewResErrors>[0]);
  }
}

async function putRawJson<T>(url: string, payload: string): Promise<AppAxiosResponse<T>> {
  const requestUrl = `${getApiUrl()}${url}`;
  try {
    const res = await axios.put<T>(requestUrl, payload, {
      headers: {
        ...returnHeaders(),
        'Content-Type': 'application/json',
      },
      transformRequest: [(data) => data],
    });
    return res as AppAxiosResponse<T>;
  } catch (e) {
    return viewResErrors<T>(e as Parameters<typeof viewResErrors>[0]);
  }
}

/**
 * ReportDto.Create: name + visibility + definition как объект
 * (не строка — иначе no String-argument constructor for Create/definition).
 * Плоский selectedFields в корне бэк не маппит в parameters.
 */
function buildCreatePayload(body: SavedReportWriteBody): string {
  const definition = sanitizeDefinition(body.definition);
  const definitionJson = serializeReportQueryRequest(definition as ReportQueryRequest);
  return `{"name":${JSON.stringify(body.name.trim())},"visibility":${JSON.stringify(
    body.visibility || 'private',
  )},"definition":${definitionJson}}`;
}

/**
 * ReportDto.Update (PUT /reports/{id}): только через dataForUpdate —
 * плоское тело даёт 400 «Поле даты не может быть пустым» (проверено на бэке).
 */
function buildUpdatePayload(body: SavedReportWriteBody): string {
  const definition = sanitizeDefinition(body.definition);
  const definitionJson = serializeReportQueryRequest(definition as ReportQueryRequest);
  const parts = [
    `"name":${JSON.stringify(body.name.trim())}`,
    `"visibility":${JSON.stringify(body.visibility || 'private')}`,
    `"definition":${definitionJson}`,
  ];
  if (body.entityName?.trim()) {
    parts.push(`"entityName":${JSON.stringify(body.entityName.trim())}`);
  }
  return `{"dataForUpdate":{${parts.join(',')}}}`;
}

/** POST /api/v1/reports/{entityName}/save — сохранить параметры отчёта. */
export async function saveReportForEntity(
  entityName: string,
  body: SavedReportWriteBody,
): Promise<ReportDashboardAllotmentReport> {
  const encoded = encodeURIComponent(entityName);
  const res = await postRawJson<ReportDashboardAllotmentReport>(
    `api/v1/reports/${encoded}/save`,
    buildCreatePayload(body),
  );
  return unwrap(res);
}

/** GET /api/v1/reports/{id} */
export async function fetchSavedReportById(id: number): Promise<ReportDashboardAllotmentReport> {
  const res = await getQuery<ReportDashboardAllotmentReport>({
    url: `api/v1/reports/${id}`,
  });
  return unwrap(res);
}

/** PUT /api/v1/reports/{id} — тело { dataForUpdate: { name, visibility, definition } }. */
export async function updateSavedReport(
  id: number,
  body: SavedReportWriteBody,
): Promise<ReportDashboardAllotmentReport> {
  const res = await putRawJson<ReportDashboardAllotmentReport>(
    `api/v1/reports/${id}`,
    buildUpdatePayload(body),
  );
  return unwrap(res);
}

/** DELETE /api/v1/reports/{id} */
export async function deleteSavedReport(id: number): Promise<void> {
  const res = await deleteQuery<unknown>({
    url: `api/v1/reports/${id}`,
  });
  if (res.isError) {
    throw new Error(res.message || res.detail || 'failed to delete saved report');
  }
}

export type SavedReportsListFilters = {
  /** ISO-дата начала; уходит в all.createdAt.greaterThanOrEqual. */
  startDate?: string;
  /** ISO-дата окончания; уходит в all.createdAt.lessThanOrEqual через конец суток. */
  endDate?: string;
  /** Подстрока названия; уходит в all.name.contains. */
  nameContains?: string;
};

function savedReportsDateFilterQuery(filters?: SavedReportsListFilters): string {
  let query = '';
  if (filters?.startDate) {
    const date = new Date(filters.startDate).toISOString();
    query += `&all.createdAt.greaterThanOrEqual=${encodeURIComponent(date)}`;
  }
  if (filters?.endDate) {
    query += `&all.createdAt.lessThanOrEqual=${encodeURIComponent(
      DateUtils.getEndFilterDate(filters.endDate),
    )}`;
  }
  const nameContains = Formatters.removeExtraSpaces(filters?.nameContains ?? '');
  if (nameContains) {
    query += `&all.name.contains=${encodeURIComponent(nameContains)}`;
  }
  return query;
}

/** GET /api/v1/reports — список активных сохранённых отчётов (первая порция до 500). */
export async function fetchSavedReports(
  filters?: SavedReportsListFilters,
): Promise<ReportDashboardAllotmentReport[]> {
  const res = await getQuery<
    ReportDashboardAllotmentReport[] | { content?: ReportDashboardAllotmentReport[] }
  >({
    url: `api/v1/reports?page=0&size=500&all.isActive.equals=true${currentBranchFilterQuery()}${savedReportsDateFilterQuery(filters)}`,
  });
  const data = unwrap(res);
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.content)) return data.content;
  return [];
}

function parseSavedReportDefinition(
  definition: unknown,
): ReportDashboardAllotmentDefinition | null {
  if (definition && typeof definition === 'object' && !Array.isArray(definition)) {
    return definition as ReportDashboardAllotmentDefinition;
  }
  if (typeof definition !== 'string' || !definition.trim()) return null;
  try {
    const parsed = JSON.parse(definition) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as ReportDashboardAllotmentDefinition;
    }
  } catch {
    return null;
  }
  return null;
}

/** Переименовать сохранённый отчёт, не меняя его definition. */
export async function renameSavedReport(id: number, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Введите название отчёта');
  }
  const report = await fetchSavedReportById(id);
  const definition = parseSavedReportDefinition(report.definition);
  if (!definition) {
    throw new Error('Не удалось получить параметры отчёта');
  }
  const definitionEntity =
    typeof definition.entityName === 'string' ? definition.entityName.trim() : '';
  const entityName = report.entityName?.trim() || definitionEntity;
  await updateSavedReport(id, {
    name: trimmed,
    visibility: report.visibility || 'private',
    entityName: entityName || undefined,
    definition: {
      ...definition,
      ...(entityName ? { entityName } : {}),
      pageableDto: definition.pageableDto ?? { limit: 25, offset: 0, sort: [] },
    },
  });
}

export function isDuplicateReportNameError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /уже существует|already exists|duplicate/i.test(message);
}

/** Найти сохранённый отчёт по точному имени (после 400 «имя уже существует»). */
export async function findSavedReportByName(
  name: string,
): Promise<ReportDashboardAllotmentReport | null> {
  const needle = name.trim().toLowerCase();
  if (!needle) return null;
  try {
    const list = await fetchSavedReports();
    return list.find((item) => (item.name ?? '').trim().toLowerCase() === needle) ?? null;
  } catch {
    return null;
  }
}

/** На случай, если PUT через putQuery удобнее без Long-маркеров. */
export async function updateSavedReportMeta(
  id: number,
  patch: { name?: string; visibility?: string },
): Promise<ReportDashboardAllotmentReport> {
  const res = await putQuery<ReportDashboardAllotmentReport, typeof patch>({
    url: `api/v1/reports/${id}`,
    data: patch,
  });
  return unwrap(
    res as {
      data: ReportDashboardAllotmentReport | null;
      isError?: boolean;
      message?: string;
      detail?: string;
    },
  );
}
