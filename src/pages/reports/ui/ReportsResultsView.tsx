import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';

import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useMediaQuery, Box, CircularProgress, IconButton, TablePagination, Tooltip, Typography } from '@mui/material';
import type { GridPaginationModel } from '@mui/x-data-grid';

import { dashboardStore } from '@pages/reports/dashboard/model/dashboardStore';
import {
  alignReportGridSortModelToColumnFields,
  buildReportGridSortModelFromSortParams,
  buildReportSortFieldMap,
  buildReportSortParams,
  isReportSortFieldHidden,
  reportSortParamsEqual,
} from '@pages/reports/lib/buildReportSortParam';
import {
  getReportGridRowId,
  mapReportContentToResultGrid,
} from '@pages/reports/lib/mapReportContentToResultGrid';
import { buildReportChartFieldOptions } from '@pages/reports/lib/buildReportChartFieldOptions';
import {
  resetReportsTablePaginationStorage,
  resetReportsTableStorageForForm,
} from '@pages/reports/lib/resetReportsTablePaginationStorage';
import { buildReportColumnAliasMap } from '@pages/reports/lib/reportSelectedFieldAliases';
import { shouldLoadVehicleLabelMaps } from '@pages/reports/lib/reportVehicleContext';
import { getPrimaryReportOutputRow } from '@pages/reports/model/reportsStore';
import { reportGenerationStore } from '@pages/reports/model/reportGenerationStore';
import { reportsStore } from '@pages/reports/model/reportsStore';
import { normalizeChartSpec, CHART_REPORT_PAGE_SIZE, type ReportChartSpec } from '@pages/reports/types/chartSpec';
import { normalizeReportViewMode } from '@pages/reports/types/reportApiTypes';
import { MobilePaginationWithJump, TablePaginationJumpActions } from '@shared/components/Pagination';
import { Table } from '@shared/components/Table/Table';
import { StorageKeys } from '@shared/const/storageKeys';
import { useSavedLocalTableSorts } from '@shared/hooks/useSavedLocalTableSorts';
import { ensureSafeGridScrollToIndexes } from '@shared/lib/safeScrollToIndexes';
import { breakpoints } from '@widgets/nav_bar/breakpoints';

import styles from './Reports.module.scss';
import { ReportChartCanvas } from './ReportChartCanvas';
import { ReportChartSettingsPanel } from './ReportChartSettingsPanel';

type ReportsRestoreState = {
  page: number;
  pageSize: number;
  sort: string[];
};

/**
 * После remount Table (key=reportTableKey) внутренности DataGrid (scroll) ещё могут
 * быть undefined — setPage/setSortModel тогда падают на `.current`.
 * Перед вызовом патчим scrollToIndexes (MUI сам дергает его на paginationModelChange).
 */
function safeReportGridApi(
  apiRef: { current?: { setSortModel?: (m: unknown) => void; setPage?: (p: number) => void; setPaginationModel?: (m: GridPaginationModel) => void } | null },
  run: (api: NonNullable<(typeof apiRef)['current']>) => void,
) {
  const invoke = () => {
    ensureSafeGridScrollToIndexes(apiRef);
    const api = apiRef?.current;
    if (!api) return;
    try {
      run(api);
    } catch {
      // DataGrid scroll/pagination internals not ready
    }
  };
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(invoke);
  } else {
    setTimeout(invoke, 0);
  }
}

export function ReportsResultsView() {
  const { t } = useTranslation();
  const location = useLocation();
  const isMobile = useMediaQuery(breakpoints.mobile);
  const vehicleLabelMaps = reportsStore((s) => s.vehicleLabelMaps);
  const loadVehicleLabelMaps = reportsStore((s) => s.loadVehicleLabelMaps);
  const metadata = reportsStore((s) => s.metadata);
  const entities = reportsStore((s) => s.entities);
  const outputRows = reportsStore((s) => s.outputRows);
  const lastResult = reportGenerationStore((s) => s.lastResult);
  const isLoadingPage = reportGenerationStore((s) => s.isLoadingPage);
  const isAppendingChart = reportGenerationStore((s) => s.isAppendingChart);
  const chartExhausted = reportGenerationStore((s) => s.chartExhausted);
  const appendChartPage = reportGenerationStore((s) => s.appendChartPage);
  const isGenerating = reportGenerationStore((s) => s.isGenerating);
  const queryContext = reportGenerationStore((s) => s.queryContext);
  const storePagination = reportGenerationStore((s) => s.pagination);
  const loadReportPage = reportGenerationStore((s) => s.loadReportPage);
  const setPagination = reportGenerationStore((s) => s.setPagination);
  const setSort = reportGenerationStore((s) => s.setSort);
  const sort = reportGenerationStore((s) => s.sort);
  const viewMode = reportsStore((s) => normalizeReportViewMode(s.viewMode));
  const chartSpec = reportsStore((s) => s.chartSpec);
  const setChartSpec = reportsStore((s) => s.setChartSpec);

  const [tableState, apiRef, changeTableState, changeTableSorts] = useSavedLocalTableSorts(
    StorageKeys.REPORTS_TABLE_SORTS,
    [],
  );

  const pageSizeRef = useRef(tableState.pageSize);
  pageSizeRef.current = tableState.pageSize;

  const lastSyncedReportKeyRef = useRef<string | null>(null);
  /**
   * После формирования модалка уже сделала полный POST.
   * Пока latch === reportTableKey — sort-effect НЕ вызывает loadReportPage
   * (второй усечённый query без sort не нужен). Снимается только когда
   * sortModel совпал с pageable.sort, либо пользователь явно сменил сортировку стрелкой.
   */
  const suppressSortFetchForReportKeyRef = useRef<string | null>(null);
  /**
   * После «Сформировать» page=0 уже в store/ответе, но remount Table + useSavedLocalTableSorts
   * кратко вызывает setPage(N) из in-memory localStorage → второй query на страницу N.
   * Пока latch === reportTableKey — игнорируем такие stale pagination callbacks.
   */
  const suppressPaginationFetchForReportKeyRef = useRef<string | null>(null);
  /**
   * Возврат на вкладку «Отчёты» с уже открытой page N: кратко удерживаем N и
   * не даём stale setPage(0) из localStorage уйти в loadReportPage(0).
   */
  const preservePaginationPageRef = useRef<number | null>(null);
  /** Предыдущий sortModel — чтобы отличить снятие стрелки пользователем от сброса DataGrid. */
  const prevGridSortModelRef = useRef(tableState.sortModel);
  const lastReportsRestoreKeyRef = useRef<string | null>(null);
  const tablePageRef = useRef(tableState.page);
  tablePageRef.current = tableState.page;

  const reportTableKey = useMemo(
    () =>
      queryContext
        ? `${queryContext.entityName}:${JSON.stringify(queryContext.body)}:${(queryContext.sort ?? []).join('|')}`
        : 'report-empty',
    [queryContext],
  );

  const primaryField = useMemo(() => {
    const primaryRow = getPrimaryReportOutputRow();
    const key = primaryRow.selectedOutputFields[0] ? String(primaryRow.selectedOutputFields[0].value) : '';
    if (!key || !metadata?.fields) return null;
    return metadata.fields.find((f) => f.fieldName === key) ?? null;
  }, [outputRows, metadata]);

  const reportTableFieldsMetadataByRowId = reportsStore(
    (s) => s.reportTableFieldsMetadataByRowId,
  );
  const referenceEntityMetadataByName = reportsStore((s) => s.referenceEntityMetadataByName);
  const activeOutputRows = useMemo(
    () => outputRows.filter((row) => row.selectedOutputFields.length > 0),
    [outputRows],
  );
  const fieldMap = useMemo(
    () => new Map((metadata?.fields ?? []).map((f) => [f.fieldName, f])),
    [metadata],
  );

  const reportEntityName = metadata?.entityName ?? null;
  const contentColumnKeysSig = lastResult?.content?.length
    ? Object.keys(lastResult.content[0] ?? {}).join('\0')
    : '';

  useEffect(() => {
    if (!reportEntityName) return;
    if (
      shouldLoadVehicleLabelMaps({
        entityMetadata: metadata,
        contentColumnKeys: contentColumnKeysSig ? contentColumnKeysSig.split('\0') : [],
      })
    ) {
      void loadVehicleLabelMaps();
    }
  }, [reportEntityName, contentColumnKeysSig, loadVehicleLabelMaps, metadata]);

  const paginationModel = useMemo(
    () => ({ page: storePagination.page, pageSize: storePagination.pageSize }),
    [storePagination.page, storePagination.pageSize],
  );

  // Идемпотентный патч scrollToIndexes: на render + layout + rAF, чтобы успеть до
  // paginationModelChange MUI (иначе remount при «Сформировать» → TypeError .current).
  ensureSafeGridScrollToIndexes(apiRef);
  useLayoutEffect(() => {
    ensureSafeGridScrollToIndexes(apiRef);
    const raf = requestAnimationFrame(() => ensureSafeGridScrollToIndexes(apiRef));
    const t = window.setTimeout(() => ensureSafeGridScrollToIndexes(apiRef), 0);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [reportTableKey, apiRef, lastResult?.content?.length, isGenerating]);

  // Сброс страницы при новом отчёте / очистке. Compose-sort не затираем — нужен для page и edit.
  useLayoutEffect(() => {
    if (!queryContext) {
      lastSyncedReportKeyRef.current = null;
      suppressPaginationFetchForReportKeyRef.current = null;
      preservePaginationPageRef.current = null;
      const pageSize = pageSizeRef.current;
      resetReportsTablePaginationStorage(pageSize);
      setPagination({ page: 0, pageSize });
      setSort([]);
      changeTableState({ page: 0, pageSize });
      changeTableSorts([]);
      safeReportGridApi(apiRef, (api) => {
        api.setSortModel?.([]);
        api.setPage?.(0);
        api.setPaginationModel?.({ page: 0, pageSize });
      });
      return;
    }
    const composeSort = queryContext.sort ?? [];
    // Всегда блокируем sort-effect после setQueryContext из модалки — в т.ч. при
    // повторном «Сформировать» с тем же body/sort (reportTableKey не меняется).
    suppressSortFetchForReportKeyRef.current = reportTableKey;
    setSort(composeSort);

    const pageSize = pageSizeRef.current;
    const keyChanged = lastSyncedReportKeyRef.current !== reportTableKey;
    // Источник истины — store: после «Сформировать» там 0; после ухода на page N и
    // возврата на вкладку — N (zustand живёт между unmount ReportsPage).
    const storePagination = reportGenerationStore.getState().pagination;
    const storePage = storePagination.page;
    const storePageSize = storePagination.pageSize || pageSize;
    // Store уже page=0 после «Сформировать»; tableState/localStorage могут ещё держать N.
    const needsFirstPageSync = storePage === 0 && tablePageRef.current !== 0;

    if (storePage === 0 && (keyChanged || needsFirstPageSync)) {
      // Переформирование / первая страница → page 0; sortModel = compose-sort
      // этого отчёта (не стрелка предыдущего) — иначе 409 на чужом поле.
      resetReportsTableStorageForForm(
        storePageSize,
        buildReportGridSortModelFromSortParams(
          composeSort,
          queryContext.body.selectedFields,
        ),
      );
      suppressPaginationFetchForReportKeyRef.current = reportTableKey;
      changeTableState({ page: 0, pageSize: storePageSize });
      setPagination({ page: 0, pageSize: storePageSize });
      safeReportGridApi(apiRef, (api) => {
        api.setPage?.(0);
        api.setPaginationModel?.({ page: 0, pageSize: storePageSize });
      });
      // Не ждать обязательный page=0 callback — иначе latch может заблокировать page>0.
      const latchKey = reportTableKey;
      const clearLatch = () => {
        if (suppressPaginationFetchForReportKeyRef.current === latchKey) {
          suppressPaginationFetchForReportKeyRef.current = null;
        }
      };
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => requestAnimationFrame(clearLatch));
      } else {
        setTimeout(clearLatch, 0);
      }
    } else if (keyChanged && storePage > 0) {
      // Remount вкладки «Отчёты»: тот же отчёт → UI на page N.
      // /query не нужен, если lastResult уже с этой страницы; page=0 не запрашиваем.
      suppressPaginationFetchForReportKeyRef.current = null;
      preservePaginationPageRef.current = storePage;
      pageSizeRef.current = storePageSize;
      changeTableState({ page: storePage, pageSize: storePageSize });
      safeReportGridApi(apiRef, (api) => {
        api.setPage?.(storePage);
        api.setPaginationModel?.({ page: storePage, pageSize: storePageSize });
      });
      const lastNumber = reportGenerationStore.getState().lastResult?.number;
      if (typeof lastNumber === 'number' && lastNumber !== storePage) {
        void reportGenerationStore.getState().loadReportPage(storePage, storePageSize);
      }
      const preservePage = storePage;
      const clearPreserve = () => {
        if (preservePaginationPageRef.current === preservePage) {
          preservePaginationPageRef.current = null;
        }
      };
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => requestAnimationFrame(clearPreserve));
      } else {
        setTimeout(clearPreserve, 0);
      }
    }

    if (!keyChanged) {
      return;
    }
    lastSyncedReportKeyRef.current = reportTableKey;

    const sortOnHiddenColumn = isReportSortFieldHidden(
      composeSort,
      queryContext.hiddenColumnKeys,
      queryContext.body.selectedFields,
    );

    // Скрытая колонка сортировки: в гриде field нет — sortModel не ставим.
    // pageable.sort оставляем (ORDER BY уже в первом ответе + restore при edit).
    const gridSortModel = sortOnHiddenColumn
      ? []
      : buildReportGridSortModelFromSortParams(
          composeSort,
          queryContext.body.selectedFields,
        );

    changeTableSorts(gridSortModel);
    safeReportGridApi(apiRef, (api) => {
      api.setSortModel?.(gridSortModel);
      // Не затирать page N при возврате на вкладку (store — источник истины).
      api.setPage?.(storePage);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync once per reportTableKey
  }, [reportTableKey, queryContext]);

  useLayoutEffect(() => {
    const restore = (location.state as { reportsRestore?: ReportsRestoreState } | null)
      ?.reportsRestore;
    if (!restore || !queryContext) return;

    const restoreKey = `${reportTableKey}:${restore.page}:${restore.pageSize}:${restore.sort.join('|')}`;
    if (lastReportsRestoreKeyRef.current === restoreKey) return;
    lastReportsRestoreKeyRef.current = restoreKey;

    const { pagination, isGenerating } = reportGenerationStore.getState();
    if (isGenerating) return;

    // Явный restore (карта и т.п.) — не глушить пагинацию.
    suppressPaginationFetchForReportKeyRef.current = null;
    preservePaginationPageRef.current = null;
    pageSizeRef.current = restore.pageSize;
    changeTableState({ page: restore.page, pageSize: restore.pageSize });
    setPagination({ page: restore.page, pageSize: restore.pageSize });
    if (!reportSortParamsEqual(restore.sort, reportGenerationStore.getState().sort)) {
      setSort(restore.sort);
    }
    safeReportGridApi(apiRef, (api) => {
      api.setPage?.(restore.page);
      api.setPaginationModel?.({ page: restore.page, pageSize: restore.pageSize });
    });

    if (restore.page !== pagination.page || restore.pageSize !== pagination.pageSize) {
      void loadReportPage(restore.page, restore.pageSize);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once per returnNavigation
  }, [location.state, queryContext, reportTableKey]);

  const rowIdOffset = storePagination.page * storePagination.pageSize;

  const columnAliases = useMemo(
    () => buildReportColumnAliasMap(queryContext?.body.selectedFields),
    [queryContext?.body.selectedFields],
  );

  const reportGroupBy = queryContext?.body.groupBy;

  const sortFieldByColumn = useMemo(() => {
    if (!queryContext?.body.selectedFields || !metadata?.entityName) {
      return new Map<string, string>();
    }
    return buildReportSortFieldMap(queryContext.body.selectedFields, reportGroupBy);
  }, [queryContext?.body.selectedFields, reportGroupBy, metadata?.entityName]);

  const frozenColumnHeaderLabels = queryContext?.columnHeaderLabels;

  const { columns, rows } = useMemo(() => {
    if (!lastResult?.content?.length) {
      return { columns: [], rows: [] };
    }
    const grid = mapReportContentToResultGrid(
      lastResult.content,
      primaryField,
      rowIdOffset,
      t,
      vehicleLabelMaps,
      metadata,
      activeOutputRows,
      fieldMap,
      reportTableFieldsMetadataByRowId,
      columnAliases,
      referenceEntityMetadataByName,
      queryContext?.body.selectedFields,
      entities,
      reportGroupBy,
      queryContext?.hiddenColumnKeys ?? [],
      // Подписи «Текущего состава» (карандаш) — база для headerName; суффикс
      // агрегации добавляется внутри маппера ПОВЕРХ (frozen не стирает «(Количество)»).
      frozenColumnHeaderLabels,
    );

    return grid;
  }, [
    lastResult,
    primaryField,
    rowIdOffset,
    vehicleLabelMaps,
    t,
    metadata,
    activeOutputRows,
    fieldMap,
    reportTableFieldsMetadataByRowId,
    columnAliases,
    referenceEntityMetadataByName,
    queryContext?.body.selectedFields,
    entities,
    frozenColumnHeaderLabels,
    reportGroupBy,
    queryContext?.hiddenColumnKeys,
  ]);

  // После появления колонок — подогнать field sortModel (fieldName ↔ alias),
  // иначе стрелка не рисуется при groupBy + агрегации / alias в content.
  useLayoutEffect(() => {
    if (!queryContext || !columns.length) return;
    const composeSort = queryContext.sort ?? [];
    if (!composeSort.length) return;
    if (
      isReportSortFieldHidden(
        composeSort,
        queryContext.hiddenColumnKeys,
        queryContext.body.selectedFields,
      )
    ) {
      return;
    }

    const columnFields = columns.map((col) => String(col.field ?? '')).filter(Boolean);
    const aligned = alignReportGridSortModelToColumnFields(
      buildReportGridSortModelFromSortParams(
        composeSort,
        queryContext.body.selectedFields,
      ),
      columnFields,
      queryContext.body.selectedFields,
    );
    if (!aligned.length) return;

    const current = tableState.sortModel[0];
    const next = aligned[0];
    if (current?.field === next.field && current?.sort === next.sort) return;

    changeTableSorts(aligned);
    safeReportGridApi(apiRef, (api) => {
      api.setSortModel?.(aligned);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- align when columns ready for this report
  }, [reportTableKey, columns, queryContext]);

  const handlePaginationModelChange = useCallback(
    (model: GridPaginationModel) => {
      const { pagination, queryContext: ctx, isLoadingPage, isGenerating } =
        reportGenerationStore.getState();
      if (!ctx || isLoadingPage || isGenerating) return;

      const pageSizeChanged = pagination.pageSize !== model.pageSize;
      const nextPage = pageSizeChanged ? 0 : model.page;

      // Stale setPage(N) после remount «Сформировать» — без второго query на старую страницу.
      if (
        suppressPaginationFetchForReportKeyRef.current === reportTableKey &&
        !pageSizeChanged &&
        nextPage !== 0
      ) {
        safeReportGridApi(apiRef, (api) => {
          api.setPage?.(0);
          api.setPaginationModel?.({ page: 0, pageSize: model.pageSize });
        });
        changeTableState({ page: 0, pageSize: model.pageSize });
        return;
      }
      if (
        suppressPaginationFetchForReportKeyRef.current === reportTableKey &&
        nextPage === 0
      ) {
        suppressPaginationFetchForReportKeyRef.current = null;
      }

      // Возврат на вкладку: stale setPage(0) не должен уходить в /query page=0.
      const preservePage = preservePaginationPageRef.current;
      if (
        preservePage != null &&
        !pageSizeChanged &&
        nextPage !== preservePage
      ) {
        safeReportGridApi(apiRef, (api) => {
          api.setPage?.(preservePage);
          api.setPaginationModel?.({ page: preservePage, pageSize: model.pageSize });
        });
        changeTableState({ page: preservePage, pageSize: model.pageSize });
        return;
      }
      if (preservePage != null && nextPage === preservePage) {
        preservePaginationPageRef.current = null;
      }

      if (
        !pageSizeChanged &&
        nextPage === pagination.page &&
        model.pageSize === pagination.pageSize
      ) {
        return;
      }

      pageSizeRef.current = model.pageSize;
      changeTableState({ page: nextPage, pageSize: model.pageSize });
      void loadReportPage(nextPage, model.pageSize);
    },
    [apiRef, changeTableState, loadReportPage, reportTableKey],
  );

  // Стрелки грида → pageable.sort. После формирования модалки POST уже был —
  // повторный query только при реальной смене сортировки пользователем.
  useEffect(() => {
    if (!queryContext) return;

    const { isGenerating, isLoadingPage, sort, pagination } =
      reportGenerationStore.getState();
    if (isGenerating || isLoadingPage) return;

    const composeSort = queryContext.sort ?? [];
    const nextSort = buildReportSortParams(
      tableState.sortModel,
      sortFieldByColumn,
      reportGroupBy,
    );

    const prevGridSortModel = prevGridSortModelRef.current;
    prevGridSortModelRef.current = tableState.sortModel;
    // ASC/DESC → снятие стрелки: был sortModel, стал [] — нужен query без sort.
    const userClearedGridSort =
      prevGridSortModel.length > 0 && tableState.sortModel.length === 0;

    const sortFetchSuppressed =
      suppressSortFetchForReportKeyRef.current === reportTableKey;

    if (sortFetchSuppressed) {
      // Модель совпала с pageable.sort — можно снова слушать стрелки.
      if (reportSortParamsEqual(nextSort, sort)) {
        suppressSortFetchForReportKeyRef.current = null;
        return;
      }

      // Пустой/битый sortModel после form (скрыть глазом, remount колонок) —
      // не POST. Для видимой колонки пробуем восстановить стрелку без запроса.
      if (nextSort.length === 0 && sort.length > 0) {
        if (
          !isReportSortFieldHidden(
            sort,
            queryContext.hiddenColumnKeys,
            queryContext.body.selectedFields,
          )
        ) {
          const columnFields = columns
            .map((col) => String(col.field ?? ''))
            .filter(Boolean);
          const restored = alignReportGridSortModelToColumnFields(
            buildReportGridSortModelFromSortParams(
              sort,
              queryContext.body.selectedFields,
            ),
            columnFields,
            queryContext.body.selectedFields,
          );
          if (restored.length) {
            const restoredParams = buildReportSortParams(
              restored,
              sortFieldByColumn,
              reportGroupBy,
            );
            if (reportSortParamsEqual(restoredParams, sort)) {
              changeTableSorts(restored);
              safeReportGridApi(apiRef, (api) => {
                api.setSortModel?.(restored);
              });
            }
          }
        }
        return;
      }

      // Пользователь сразу кликнул другую сортировку — снимаем latch и идём в fetch ниже.
      if (nextSort.length > 0 && !reportSortParamsEqual(nextSort, sort)) {
        suppressSortFetchForReportKeyRef.current = null;
      } else {
        return;
      }
    }

    // Не затирать compose-sort пустым sortModel после form / сброса грида.
    // Исключение: пользователь сам снял стрелку (ASC/DESC → нет сортировки).
    if (
      nextSort.length === 0 &&
      composeSort.length > 0 &&
      reportSortParamsEqual(sort, composeSort) &&
      !userClearedGridSort
    ) {
      return;
    }

    if (reportSortParamsEqual(sort, nextSort)) return;

    setSort(nextSort);
    const ctx = reportGenerationStore.getState().queryContext;
    if (ctx && !reportSortParamsEqual(ctx.sort ?? [], nextSort)) {
      const updatedContext = { ...ctx, sort: nextSort };
      reportGenerationStore.setState({ queryContext: updatedContext });
      if (updatedContext.savedReportId != null) {
        void dashboardStore.getState().syncOpenedFullReportToDashboards(updatedContext);
      }
    }
    changeTableState({ page: 0, pageSize: pagination.pageSize });
    setPagination({ page: 0 });
    safeReportGridApi(apiRef, (api) => {
      api.setPage?.(0);
    });
    void loadReportPage(0, pagination.pageSize);
  }, [
    reportTableKey,
    queryContext,
    tableState.sortModel,
    tableState.sortModel[0]?.field,
    tableState.sortModel[0]?.sort,
    sortFieldByColumn,
    reportGroupBy,
    columns,
    changeTableState,
    changeTableSorts,
    loadReportPage,
    setPagination,
    setSort,
    apiRef,
  ]);

  const totalElements = lastResult?.totalElements ?? 0;
  const showReportColumnHeaders = Boolean(queryContext && columns.length > 0);
  const isChartView = viewMode === 'chart';

  const chartFieldOptions = useMemo(
    () =>
      buildReportChartFieldOptions(
        queryContext,
        (lastResult?.content as Array<Record<string, unknown>> | undefined) ?? null,
      ),
    [queryContext, lastResult?.content],
  );

  const handleChartSpecChange = useCallback(
    (next: ReportChartSpec) => {
      setChartSpec(next);
      const ctx = reportGenerationStore.getState().queryContext;
      if (ctx) {
        reportGenerationStore.getState().setQueryContext({
          ...ctx,
          chartSpec: normalizeChartSpec(next),
        });
      }
    },
    [setChartSpec],
  );

  // Восстановление chartSpec при смене сформированного отчёта.
  useEffect(() => {
    if (!queryContext?.chartSpec) return;
    setChartSpec(queryContext.chartSpec);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при смене отчёта
  }, [reportTableKey, setChartSpec]);

  // Режим графика: первая порция 100 строк; дальше — appendChartPage по скроллу вправо.
  useEffect(() => {
    if (!isChartView || !queryContext) return;
    const total = lastResult?.totalElements ?? 0;
    if (total <= 0) return;
    // Порция нужного размера уже в lastResult — дальше только append, иначе page 0
    // запрашивался бы по кругу (видимых строк меньше 100 из-за фильтра анонимных).
    if ((lastResult?.size ?? 0) >= CHART_REPORT_PAGE_SIZE) return;
    const loaded = Array.isArray(lastResult?.content) ? lastResult.content.length : 0;
    if (loaded >= Math.min(total, CHART_REPORT_PAGE_SIZE)) return;
    if (isLoadingPage || isGenerating || isAppendingChart) return;
    void loadReportPage(0, CHART_REPORT_PAGE_SIZE);
  }, [
    isChartView,
    queryContext,
    lastResult?.totalElements,
    lastResult?.size,
    lastResult?.content,
    isLoadingPage,
    isGenerating,
    isAppendingChart,
    loadReportPage,
  ]);

  const chartRows = (lastResult?.content as Array<Record<string, unknown>>) ?? [];
  const chartHasMore = chartRows.length < totalElements && !chartExhausted;
  const handleChartReachEnd = useCallback(() => appendChartPage(), [appendChartPage]);
  const [chartSettingsCollapsed, setChartSettingsCollapsed] = useState(false);

  const handleMobilePageChange = useCallback(
    (newPage: number) => {
      handlePaginationModelChange({
        page: newPage,
        pageSize: storePagination.pageSize,
      });
    },
    [handlePaginationModelChange, storePagination.pageSize],
  );

  return (
    <div
      className={`${styles.tableWrapper} ${showReportColumnHeaders && !isChartView ? styles.tableAreaWithReportHeaders : ''}`}>
      {isChartView ? (
        <div className={styles.chartsArea}>
          {(isLoadingPage || isGenerating) && chartRows.length === 0 ? (
            <Box className={styles.chartsLoading}>
              <CircularProgress size={48} />
              <Typography color="text.secondary">{t('reports.chartLoading')}</Typography>
            </Box>
          ) : (
            <>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: 'block', mb: 1, flexShrink: 0 }}>
                {chartHasMore
                  ? t('reports.chartRowsHintPaged', {
                      defaultValue:
                        'Загружено {{count}} из {{total}}. Прокрутите график вправо для подгрузки следующих {{pageSize}}.',
                    })
                      .replace('{{count}}', String(chartRows.length))
                      .replace('{{total}}', String(totalElements))
                      .replace('{{pageSize}}', String(CHART_REPORT_PAGE_SIZE))
                  : t('reports.chartRowsHint', {
                      defaultValue: 'Строк в графике: {{count}}',
                    }).replace('{{count}}', String(chartRows.length))}
              </Typography>
              <div className={styles.chartsBody}>
                <div className={styles.chartsCanvasCol}>
                  <ReportChartCanvas
                    rows={chartRows}
                    spec={chartSpec}
                    groupBy={queryContext?.body.groupBy}
                    height="100%"
                    hasMore={chartHasMore}
                    loadingMore={isAppendingChart}
                    onReachEnd={handleChartReachEnd}
                  />
                </div>
                <div
                  className={`${styles.chartsSettingsCol} ${
                    chartSettingsCollapsed ? styles.chartsSettingsColCollapsed : ''
                  }`}>
                  <Tooltip
                    title={
                      chartSettingsCollapsed
                        ? t('reports.chartSettingsExpand', { defaultValue: 'Показать настройки' })
                        : t('reports.chartSettingsCollapse', { defaultValue: 'Скрыть настройки' })
                    }>
                    <IconButton
                      size="small"
                      className={styles.chartsSettingsToggle}
                      onClick={() => setChartSettingsCollapsed((prev) => !prev)}
                      aria-label={
                        chartSettingsCollapsed
                          ? t('reports.chartSettingsExpand', { defaultValue: 'Показать настройки' })
                          : t('reports.chartSettingsCollapse', { defaultValue: 'Скрыть настройки' })
                      }>
                      {chartSettingsCollapsed ? (
                        <ChevronLeftIcon fontSize="small" />
                      ) : (
                        <ChevronRightIcon fontSize="small" />
                      )}
                    </IconButton>
                  </Tooltip>
                  {!chartSettingsCollapsed ? (
                    <div className={styles.chartsSettingsContent}>
                      <ReportChartSettingsPanel
                        spec={chartSpec}
                        fieldOptions={chartFieldOptions}
                        onChange={handleChartSpecChange}
                        disabled={isLoadingPage || isGenerating}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </div>
      ) : (isGenerating || isLoadingPage) && !lastResult ? (
        <Box className={styles.chartsLoading}>
          <CircularProgress size={48} />
        </Box>
      ) : (
        <>
          <div
            className={`${styles.scrollableTable} ${showReportColumnHeaders ? '' : styles.scrollableTableHideColumnHeaders}`}>
            {/*
              Монтируем DataGrid только при lastResult.
              start() больше не обнуляет lastResult (ошибка regenerate сохраняет грид);
              при первом формировании lastResult ещё null — оверлей/спиннер.
            */}
            {lastResult ? (
              <Table
                key={reportTableKey}
                columns={columns}
                rows={rows}
                rowCount={totalElements}
                paginationMode="server"
                sortingMode="server"
                paginationModel={paginationModel}
                onSortModelChange={changeTableSorts}
                apiRef={apiRef}
                pageNumber={storePagination.page}
                pageSize={storePagination.pageSize}
                loading={isLoadingPage}
                onPaginationModelChange={handlePaginationModelChange}
                getRowId={getReportGridRowId}
                pointer={false}
                disableRowSelectionOnClick
                pageSizeOptions={[25, 50, 75, 100]}
                hideFooterSelectedRowCount
                sx={{
                  '& .MuiDataGrid-virtualScroller': {
                    overflowX: 'auto',
                  },
                }}
              />
            ) : null}
          </div>
          {isMobile && lastResult ? (
            <div className={styles.mobilePagination}>
              <MobilePaginationWithJump
                page={storePagination.page}
                pageSize={storePagination.pageSize}
                totalCount={totalElements}
                loading={isLoadingPage || isGenerating}
                onPageChange={handleMobilePageChange}
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
