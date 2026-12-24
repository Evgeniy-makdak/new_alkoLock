import i18n from 'i18next';

import { REPORT_QUERY_TRANSPORT_ERROR, executeReportQuery } from '../api/reportsApi';
import { reportGenerationStore } from '../model/reportGenerationStore';
import { reportsStore } from '../model/reportsStore';
import { CHART_REPORT_PAGE_SIZE } from '../types/chartSpec';
import { normalizeReportViewMode, type ReportQueryRequest } from '../types/reportApiTypes';

import { buildReportGridSortModelFromSortParams } from './buildReportSortParam';
import {
  isReportImplicitBranchQueryFilter,
  resolveReportCanonicalBranchFilterFieldName,
} from './reportImplicitBranchFilter';
import { resetReportsTableStorageForForm } from './resetReportsTablePaginationStorage';

function isFormedReportBranchFilter(
  fieldName: string,
  entityName: string,
): boolean {
  const name = fieldName.trim();
  if (!name) return false;
  return (
    name === resolveReportCanonicalBranchFilterFieldName(entityName) ||
    isReportImplicitBranchQueryFilter({ fieldName: name, operator: 'in', values: [] }, null)
  );
}

/** Филиал, с которым был сформирован текущий отчёт. */
export function readReportQueryBranchId(
  body: ReportQueryRequest,
  entityName: string,
): number | null {
  const filters = body.filters ?? [];
  const canonical = resolveReportCanonicalBranchFilterFieldName(entityName);
  const filter =
    filters.find((item) => (item.fieldName ?? '').trim() === canonical) ??
    filters.find((item) => isFormedReportBranchFilter(item.fieldName ?? '', entityName));
  if (!filter) return null;
  const branchId = Number(filter.values?.[0]);
  return Number.isFinite(branchId) ? branchId : null;
}

/** Подменяет филиал в уже сформированном body, не пересобирая остальные параметры. */
export function replaceReportQueryBranchId(
  body: ReportQueryRequest,
  entityName: string,
  branchId: number,
): ReportQueryRequest {
  const canonical = resolveReportCanonicalBranchFilterFieldName(entityName);
  const filters = body.filters ?? [];
  let replaced = false;
  const nextFilters = filters.map((filter) => {
    if (!isFormedReportBranchFilter(filter.fieldName ?? '', entityName)) return filter;
    replaced = true;
    return { ...filter, values: [branchId] };
  });

  if (replaced) {
    return { ...body, filters: nextFilters };
  }

  return {
    ...body,
    filters: [...filters, { fieldName: canonical, operator: 'in', values: [branchId] }],
  };
}

/**
 * Повторно формирует текущий отчёт с прежними параметрами и новым филиалом.
 * Не синхронизирует сохранённый отчёт дашборда: это просмотр в другом филиале.
 */
export async function reformDisplayedReportForBranch(branchId: number): Promise<boolean> {
  const generation = reportGenerationStore.getState();
  const ctx = generation.queryContext;
  if (!ctx || generation.isGenerating) return false;

  const body = replaceReportQueryBranchId(ctx.body, ctx.entityName, branchId);
  const viewMode = normalizeReportViewMode(reportsStore.getState().viewMode);
  const pageSize =
    viewMode === 'chart' ? CHART_REPORT_PAGE_SIZE : generation.pagination.pageSize;
  const sort = ctx.sort ?? generation.sort ?? [];

  generation.start();
  generation.setPagination({ page: 0 });
  resetReportsTableStorageForForm(
    generation.pagination.pageSize,
    buildReportGridSortModelFromSortParams(sort, body.selectedFields),
  );

  try {
    const result = await executeReportQuery(ctx.entityName, body, {
      page: 0,
      size: pageSize,
      sort,
      branchIds: ctx.branchIds,
    });
    reportGenerationStore.getState().setQueryContext({
      ...ctx,
      body,
    });
    reportGenerationStore.getState().setSort(sort);
    reportGenerationStore.getState().completeSuccess(result);
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      reportGenerationStore.getState().finishCancelled();
      return false;
    }
    const message =
      error instanceof Error && error.message === REPORT_QUERY_TRANSPORT_ERROR
        ? i18n.t('reports.queryNetworkError')
        : error instanceof Error
          ? error.message
          : i18n.t('reports.loadError');
    reportGenerationStore.getState().completeError(message);
    return false;
  }
}
