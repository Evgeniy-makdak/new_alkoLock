import {
  normalizeReportGroupByFields,
  type ReportGroupByField,
  type ReportQueryRequest,
} from '../../types/reportApiTypes';
import type {
  BackendDashboardDto,
  DashboardAccessEntry,
  DashboardLayout,
  DashboardWidgetBinding,
  ReportDashboard,
  ReportDashboardAllotment,
  ReportDashboardAllotmentDefinition,
  ReportDashboardAllotmentPageableDto,
} from '../types';
import {
  DEFAULT_DASHBOARD_LAYOUT_SIZE,
  normalizeDashboardLayoutSize,
  parseDashboardDefinition,
  type DashboardDefinitionLayoutSize,
} from './dashboardDescription';
import { packWidgetsIntoLayout } from './dashboardLayout';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** definition с бэка → тело query для виджета / executeReportQuery. */
export function allotmentDefinitionToQueryRequest(
  definition: ReportDashboardAllotmentDefinition | ReportQueryRequest | null | undefined,
): ReportQueryRequest | null {
  if (!isRecord(definition)) return null;
  const selectedFields = Array.isArray(definition.selectedFields)
    ? definition.selectedFields
    : [];
  if (!selectedFields.length) return null;

  const body: ReportQueryRequest = {
    selectedFields: selectedFields as ReportQueryRequest['selectedFields'],
    filters: Array.isArray(definition.filters)
      ? (definition.filters as ReportQueryRequest['filters'])
      : [],
  };
  if (Array.isArray(definition.groupBy)) {
    const groupBy = normalizeReportGroupByFields(
      definition.groupBy as Array<string | ReportGroupByField>,
    );
    if (groupBy.length) body.groupBy = groupBy;
  }
  if (Array.isArray(definition.having)) {
    body.having = definition.having as ReportQueryRequest['having'];
  }
  if (Array.isArray(definition.havingConnects)) {
    body.havingConnects = definition.havingConnects as ReportQueryRequest['havingConnects'];
  }
  if (Array.isArray(definition.havingGroupConnections)) {
    body.havingGroupConnections =
      definition.havingGroupConnections as ReportQueryRequest['havingGroupConnections'];
  }
  if (Array.isArray(definition.logicConnects)) {
    body.logicConnects = definition.logicConnects as ReportQueryRequest['logicConnects'];
  }
  if (Array.isArray(definition.groupConnections)) {
    body.groupConnections = definition.groupConnections as ReportQueryRequest['groupConnections'];
  }
  return body;
}

export function pageableSortToReportSortParams(pageableDto: unknown): string[] {
  if (!isRecord(pageableDto) || !Array.isArray(pageableDto.sort)) return [];

  return pageableDto.sort.flatMap((item) => {
    if (typeof item === 'string') {
      return item.trim() ? [item.trim()] : [];
    }
    if (!isRecord(item)) return [];

    const field = typeof item.field === 'string' ? item.field.trim() : '';
    const direction =
      typeof item.direction === 'string' ? item.direction.trim().toUpperCase() : '';
    return field && (direction === 'ASC' || direction === 'DESC') ? [`${field},${direction}`] : [];
  });
}

export function reportSortParamsToPageableSort(
  sortParams: string[] | undefined,
): Array<{ field: string; direction: 'ASC' | 'DESC' }> {
  return (sortParams ?? []).flatMap((param) => {
    const separatorIndex = param.lastIndexOf(',');
    if (separatorIndex <= 0) return [];

    const field = param.slice(0, separatorIndex).trim();
    const direction = param
      .slice(separatorIndex + 1)
      .trim()
      .toUpperCase();
    return field && (direction === 'ASC' || direction === 'DESC') ? [{ field, direction }] : [];
  });
}

export function buildAllotmentDefinitionFromWidget(
  widget: DashboardWidgetBinding,
): ReportDashboardAllotmentDefinition {
  const pageableDto: ReportDashboardAllotmentPageableDto | undefined = undefined;
  return {
    ...widget.body,
    ...(pageableDto ? { pageableDto } : {}),
  };
}

/**
 * Сущность отчёта из ответа бэка: фактически приходит в report.definition.entityName
 * (отдельного поля entityName в ответе нет, хотя Swagger его описывает).
 */
export function resolveReportEntityName(
  report: ReportDashboardAllotment['report'] | null | undefined,
): string {
  const direct = report?.entityName?.trim();
  if (direct) return direct;
  const definition = report?.definition as { entityName?: unknown } | null | undefined;
  return typeof definition?.entityName === 'string' ? definition.entityName.trim() : '';
}

export function allotmentToWidgetBinding(
  allotment: ReportDashboardAllotment,
): DashboardWidgetBinding | null {
  const body = allotmentDefinitionToQueryRequest(allotment.report?.definition);
  if (!body) return null;

  // entityName — только из ответа бэка; имя отчёта — не сущность.
  const entityName = resolveReportEntityName(allotment.report);
  if (!entityName) return null;
  const definition = allotment.report?.definition;
  const definitionRecord: Record<string, unknown> | null = isRecord(definition)
    ? definition
    : null;
  const pageableDto = definitionRecord?.['pageableDto'];

  return {
    title: allotment.report?.name?.trim() || entityName,
    entityName,
    body,
    sort: pageableSortToReportSortParams(pageableDto),
    preferredViewMode: 'table',
    allotmentId: allotment.id,
    reportId: allotment.report?.id,
  };
}

/**
 * Сетка из привязанных отчётов.
 * Без layout с бэка — дефолт 4×2; с layout — pack в сохранённый размер.
 * Если сохранённая сетка меньше числа отчётов — 4×2 или наращивание строк (cols=2).
 */
export function buildLayoutFromWidgets(
  widgets: DashboardWidgetBinding[],
  layoutSize?: DashboardDefinitionLayoutSize | null,
): DashboardLayout {
  const size = layoutSize
    ? normalizeDashboardLayoutSize(layoutSize)
    : { ...DEFAULT_DASHBOARD_LAYOUT_SIZE };
  if (widgets.length > size.rows * size.cols) {
    const fallback = { ...DEFAULT_DASHBOARD_LAYOUT_SIZE };
    if (widgets.length <= fallback.rows * fallback.cols) {
      return packWidgetsIntoLayout(
        widgets,
        fallback.rows,
        fallback.cols,
        fallback.preset,
      );
    }
    const cols = fallback.cols;
    const rows = Math.min(6, Math.max(fallback.rows, Math.ceil(widgets.length / cols)));
    return packWidgetsIntoLayout(widgets, rows, cols, 'custom');
  }
  return packWidgetsIntoLayout(widgets, size.rows, size.cols, size.preset);
}

/**
 * DTO с бэка → клиентская модель.
 * Права и раскладка приходят отдельными запросами (dashboard-accesses, allotments).
 */
export function mapBackendDashboardToReportDashboard(
  dto: BackendDashboardDto,
  extras?: { layout?: DashboardLayout; access?: DashboardAccessEntry[] } | null,
): ReportDashboard {
  const now = new Date().toISOString();
  const author = dto.author;
  const ownerUserId = author?.id ?? 0;
  const ownerLabel =
    author?.fullName ||
    [author?.surname, author?.firstName, author?.middleName].filter(Boolean).join(' ').trim() ||
    author?.login ||
    (ownerUserId ? `ID ${ownerUserId}` : '');

  const parsedDefinition = parseDashboardDefinition(dto.definition);
  return {
    id: String(dto.id),
    name: dto.name?.trim() || `Дашборд ${dto.id}`,
    description: parsedDefinition.description,
    ownerUserId,
    ownerLabel,
    branchId: dto.branch?.id,
    createdAt: dto.createdAt || now,
    updatedAt: dto.lastModifiedAt || dto.createdAt || now,
    layout: extras?.layout ?? buildLayoutFromWidgets([], parsedDefinition.layout),
    access: extras?.access ?? [],
    visibility: dto.visibility || 'private',
  };
}

export function collectAllotmentIdsFromLayout(layout: DashboardLayout): number[] {
  const ids: number[] = [];
  for (const cell of layout.cells) {
    const id = cell.widget?.allotmentId;
    if (id != null && Number.isFinite(id)) ids.push(id);
  }
  return ids;
}

export function collectReportIdsFromLayout(layout: DashboardLayout): number[] {
  const ids: number[] = [];
  for (const cell of layout.cells) {
    const id = cell.widget?.reportId;
    if (id != null && Number.isFinite(id)) ids.push(id);
  }
  return ids;
}

export function parseBackendDashboardId(dashboardId: string): number | null {
  if (!/^\d+$/.test(dashboardId)) return null;
  const n = Number(dashboardId);
  return Number.isFinite(n) ? n : null;
}
