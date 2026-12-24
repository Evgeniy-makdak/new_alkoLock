import i18n from 'i18next';
import { enqueueSnackbar } from 'notistack';
import { create } from 'zustand';

import {
  REPORT_QUERY_TRANSPORT_ERROR,
  executeReportQuery,
  exportReport,
  type ReportExportFormat,
} from '../api/reportsApi';
import { buildReportExportPlan } from '../lib/buildReportExportPlan';
import { buildReportTablePdfFromRows } from '../lib/buildReportTablePdfFromRows';
import { downloadReportFile } from '../lib/downloadReportFile';
import { fetchSortedReportRowsForPdf } from '../lib/fetchSortedReportRowsForPdf';
import {
  buildReportExportCsvBlob,
  polishReportExportBlob,
} from '../lib/postProcessReportExportBlob';
import { remapReportSortParamsForExportBody } from '../lib/reportExportSortSpec';
import { buildReportColumnHeaderLabels } from '../lib/buildReportColumnHeaderLabels';
import { filterReportContentRowsForUi } from '../lib/reportAnonymousUser';
import { reportsStore } from './reportsStore';

import type { Values } from '@shared/ui/search_multiple_select';

import { CHART_REPORT_PAGE_SIZE } from '../types/chartSpec';
import type { ReportChartSpec } from '../types/chartSpec';
import type { ReportComposeGroupRow } from '../types/reportComposeGroup';
import type {
  ReportLogicOperator,
  ReportQueryRequest,
  ReportQueryResponse,
} from '../types/reportApiTypes';

export const DEFAULT_REPORT_PAGE_SIZE = 25;

export type ReportQueryContext = {
  entityName: string;
  body: ReportQueryRequest;
  /**
   * ID сохранённого отчёта, если его открыли из дашборда.
   */
  savedReportId?: number;
  /** Название сохранённого отчёта для шапки полного отчёта. */
  savedReportName?: string;
  /** Исходная сущность сохранённого отчёта, неизменная во время edit до нового сохранения. */
  savedReportEntityName?: string;
  /** Дашборд, откуда был открыт отчёт; нужен при перепривязке после смены сущности. */
  savedDashboardId?: string;
  /** Заголовки колонок на момент формирования отчёта (не пересчитываются при черновике в модалке). */
  columnHeaderLabels?: Record<string, string>;
  /**
   * Снимок «Текущий состав таблицы» (порядок + подписи, в т.ч. клоны «…_1»).
   * Нужен для edit/restore: selectedFields после expand не сохраняют UI-строки.
   */
  composeTableFields?: Values;
  /**
   * Колонки с закрытым «глазом» + идентификаторы: в payload есть, в гриде не рендерятся.
   */
  hiddenColumnKeys?: string[];
  /** Выбранные филиалы суперадмина (query: all.branch.id.in=…). */
  branchIds?: number[];
  /** Подписи выбранных филиалов для восстановления UI при редактировании. */
  branchOffices?: Values;
  /** pageable.sort на момент формирования (для edit: «Сортировка»). */
  sort?: string[];
  /** UI-ключи строк «Группировки» («field» или клон «field#N») — точный выбор варианта при edit. */
  groupByColumnKeys?: string[];
  /**
   * Снимок строк «Группировка» + having UI (оператор/значение/флаг авто-агрегации).
   * Нужен, т.к. в POST having агрегация для string-операторов может опускаться.
   */
  composeGroupRows?: ReportComposeGroupRow[];
  composeHavingLogic?: ReportLogicOperator;
  /** Сохранённые настройки графика (если отчёт смотрели/сохраняли как график). */
  chartSpec?: ReportChartSpec;
};

let reportFetchAbortController: AbortController | null = null;
let reportPageRequestSeq = 0;
/** Инкремент на каждый Save: отбрасываем устаревший async-export после нового «Сформировать»/Save. */
let reportExportRequestSeq = 0;

type ReportGenerationState = {
  isGenerating: boolean;
  isExporting: boolean;
  isLoadingPage: boolean;
  /** Тихая подгрузка следующей порции для графика (не скрывает уже отрисованный chart). */
  isAppendingChart: boolean;
  /** Режим графика: сервер отдал последнюю страницу — просить дальше нечего. */
  chartExhausted: boolean;
  progress: number;
  loaded: number;
  total: number;
  runStartedAt: number | null;
  lastResult: ReportQueryResponse | null;
  queryContext: ReportQueryContext | null;
  /** Название открываемого сохранённого отчёта, пока queryContext ещё не выставлен. */
  openedSavedReportName: string | null;
  pagination: { page: number; pageSize: number };
  sort: string[];
  setSort: (sort: string[]) => void;
  prepareNewReportView: () => void;
  start: () => void;
  getAbortSignal: () => AbortSignal | undefined;
  abortRun: () => void;
  setProgress: (loaded: number, total: number) => void;
  setQueryContext: (context: ReportQueryContext | null) => void;
  setPagination: (patch: Partial<{ page: number; pageSize: number }>) => void;
  completeSuccess: (data: ReportQueryResponse) => void;
  completeError: (message: string) => void;
  finishCancelled: () => void;
  clearResults: () => void;
  /** Сразу убрать текущий полный отчёт и показать загрузку перед открытием другого. */
  beginOpenDashboardFullReport: () => void;
  exportDisplayedReport: (format: ReportExportFormat, fileName?: string) => Promise<boolean>;
  loadReportPage: (page: number, pageSize: number) => Promise<void>;
  /**
   * Следующие CHART_REPORT_PAGE_SIZE строк в конец lastResult (режим графика).
   * @returns true, если запрос на сервер реально ушёл.
   */
  appendChartPage: () => Promise<boolean>;
};

const resetRunMetrics = {
  progress: 0,
  loaded: 0,
  total: 0,
  runStartedAt: null as number | null,
  chartExhausted: false,
};

export const reportGenerationStore = create<ReportGenerationState>()((set, get) => ({
  isGenerating: false,
  isExporting: false,
  isLoadingPage: false,
  isAppendingChart: false,
  chartExhausted: false,
  progress: 0,
  loaded: 0,
  total: 0,
  runStartedAt: null,
  lastResult: null,
  queryContext: null,
  openedSavedReportName: null,
  pagination: { page: 0, pageSize: DEFAULT_REPORT_PAGE_SIZE },
  sort: [] as string[],

  setSort: (sort) => {
    const current = get().sort;
    if (
      current.length === sort.length &&
      current.every((value, index) => value === sort[index])
    ) {
      return;
    }
    set({ sort });
  },

  prepareNewReportView: () => {
    reportExportRequestSeq += 1;
    set({
      lastResult: null,
      queryContext: null,
      openedSavedReportName: null,
      pagination: { page: 0, pageSize: get().pagination.pageSize },
      sort: [] as string[],
      chartExhausted: false,
      isExporting: false,
    });
  },

  start: () => {
    reportFetchAbortController?.abort();
    reportFetchAbortController = new AbortController();
    // Новый «Сформировать» — отбросить незавершённый Save (иначе файл смешает эпохи).
    reportExportRequestSeq += 1;
    // Не трогаем lastResult/queryContext: при ошибке «Сформировать» (409 и т.п.)
    // ранее сформированный отчёт должен остаться на экране (edit + Cancel).
    // Успех перезапишет lastResult в completeSuccess; явная очистка — clearResults /
    // prepareNewReportView.
    set({
      isGenerating: true,
      isExporting: false,
      isLoadingPage: false,
      isAppendingChart: false,
      chartExhausted: false,
      progress: 0,
      loaded: 0,
      total: 0,
      runStartedAt: Date.now(),
    });
  },

  getAbortSignal: () => reportFetchAbortController?.signal,

  abortRun: () => {
    reportFetchAbortController?.abort();
  },

  setProgress: (loaded, total) => {
    const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
    set((state) => ({
      progress: pct,
      loaded,
      total,
      runStartedAt: state.runStartedAt ?? Date.now(),
    }));
  },

  setQueryContext: (context) =>
    set({
      queryContext: context,
      openedSavedReportName:
        context?.savedReportId != null ? context.savedReportName?.trim() || null : null,
    }),

  setPagination: (patch) => {
    const current = get().pagination;
    const next = { ...current, ...patch };
    if (next.page === current.page && next.pageSize === current.pageSize) {
      return;
    }
    set({ pagination: next });
  },

  completeSuccess: (data) => {
    reportFetchAbortController = null;
    const rawContent = Array.isArray(data.content) ? data.content : [];
    const visibleContent = filterReportContentRowsForUi(rawContent);
    const pageLoaded = visibleContent.length;
    const totalElements = data.totalElements ?? pageLoaded;
    const pageIndex = typeof data.number === 'number' ? data.number : get().pagination.page;
    const visibleData = { ...data, content: visibleContent };

    const prevContext = get().queryContext;
    let queryContext = prevContext;
    if (prevContext) {
      const columnHeaderLabels =
        prevContext.columnHeaderLabels ??
        (() => {
          const rs = reportsStore.getState();
          return buildReportColumnHeaderLabels(
            visibleContent,
            rs.metadata,
            prevContext.body,
            rs.outputRows,
            rs.reportTableFieldsMetadataByRowId,
            rs.referenceEntityMetadataByName,
            rs.entities,
          );
        })();
      queryContext = { ...prevContext, columnHeaderLabels };
    }

    set({
      isGenerating: false,
      isLoadingPage: false,
      isAppendingChart: false,
      // Короткий ответ сервера = последняя страница, просить дальше бессмысленно.
      chartExhausted: rawContent.length < (data.size ?? rawContent.length),
      lastResult: visibleData,
      queryContext,
      progress: 100,
      loaded: pageLoaded,
      total: totalElements,
      runStartedAt: null,
      pagination: {
        page: pageIndex,
        pageSize: data.size ?? get().pagination.pageSize,
      },
    });
  },

  completeError: (message) => {
    reportFetchAbortController = null;
    enqueueSnackbar(message, { variant: 'error' });
    set({
      isGenerating: false,
      isLoadingPage: false,
      isAppendingChart: false,
      ...resetRunMetrics,
    });
  },

  finishCancelled: () => {
    reportFetchAbortController = null;
    set({
      isGenerating: false,
      isLoadingPage: false,
      isAppendingChart: false,
      ...resetRunMetrics,
    });
  },

  clearResults: () => {
    reportExportRequestSeq += 1;
    set({
      lastResult: null,
      queryContext: null,
      openedSavedReportName: null,
      pagination: { page: 0, pageSize: get().pagination.pageSize },
      sort: [],
      chartExhausted: false,
      isExporting: false,
    });
  },

  beginOpenDashboardFullReport: () => {
    reportPageRequestSeq += 1;
    reportFetchAbortController?.abort();
    reportFetchAbortController = null;
    reportExportRequestSeq += 1;
    set({
      lastResult: null,
      queryContext: null,
      openedSavedReportName: null,
      pagination: { page: 0, pageSize: get().pagination.pageSize },
      sort: [],
      chartExhausted: false,
      isExporting: false,
      isGenerating: false,
      isAppendingChart: false,
      isLoadingPage: true,
    });
  },

  async exportDisplayedReport(format, fileName = '') {
    const { queryContext, isGenerating, isExporting, sort, lastResult, pagination } = get();
    if (isGenerating || isExporting) return false;
    if (!queryContext) {
      enqueueSnackbar(i18n.t('reports.noReportToExport'), { variant: 'warning' });
      return false;
    }

    // Снимок только текущего сформированного отчёта — без ссылок на прошлый Save.
    const exportSeq = ++reportExportRequestSeq;
    const entityName = queryContext.entityName;
    const branchIds = queryContext.branchIds ? [...queryContext.branchIds] : undefined;
    const bodySnapshot = queryContext.body;
    const labelsSnapshot = queryContext.columnHeaderLabels
      ? { ...queryContext.columnHeaderLabels }
      : undefined;
    const hiddenSnapshot = queryContext.hiddenColumnKeys
      ? [...queryContext.hiddenColumnKeys]
      : undefined;
    // Sort снимка «Сформировать» / грида в queryContext; store.sort может отстать
    // от localStorage DataGrid после edit и дать смесь старого/нового порядка.
    const uiSort = [
      ...((queryContext.sort?.length ? queryContext.sort : sort) ?? []),
    ];
    const exportPageSize =
      pagination.pageSize > 0 ? pagination.pageSize : DEFAULT_REPORT_PAGE_SIZE;
    // Страница на экране — тот же content/порядок ties, без повторного /query.
    const seedPage =
      lastResult &&
      typeof lastResult.number === 'number' &&
      (lastResult.size ?? exportPageSize) === exportPageSize &&
      Array.isArray(lastResult.content)
        ? {
            pageNumber: lastResult.number,
            content: lastResult.content as Record<string, unknown>[],
            pageSize: exportPageSize,
            totalElements:
              typeof lastResult.totalElements === 'number'
                ? lastResult.totalElements
                : lastResult.content.length,
            isLast: Boolean(lastResult.last),
          }
        : null;

    set({ isExporting: true });
    try {
      // Как таблица на экране: без скрытых колонок, подписи из снимка.
      // Бэкенд /export игнорирует ?sort= — порядок строк = /query (как UI), не localeCompare.
      const plan = buildReportExportPlan(bodySnapshot, {
        columnHeaderLabels: labelsSnapshot,
        hiddenColumnKeys: hiddenSnapshot,
        entityName,
      });
      // Строки PDF/CSV/XLS — тот же body/pageSize/sort, что грид; seed = lastResult.
      // valueFields только для проекции колонок; selectedFields в /query не подменяем.
      const sortedRows = await fetchSortedReportRowsForPdf({
        entityName,
        plan,
        sort: uiSort,
        branchIds,
        queryBody: bodySnapshot,
        pageSize: exportPageSize,
        seedPage,
      });
      if (exportSeq !== reportExportRequestSeq) return false;

      let blob: Blob;
      if (format === 'PDF') {
        blob = await buildReportTablePdfFromRows({
          headers: plan.displayHeaders,
          rows: sortedRows,
          title: fileName.trim() || 'Отчёт',
        });
      } else if (format === 'CSV') {
        blob = buildReportExportCsvBlob(plan.displayHeaders, sortedRows);
      } else {
        // GROUP BY: бэк /export принимает sort только по RU-alias selectedFields.
        const exportSort = remapReportSortParamsForExportBody(
          uiSort,
          bodySnapshot.selectedFields,
          plan.body.selectedFields,
        );
        // XLS: структура/стили с /export, порядок/значения строк — как в UI (sortedRows).
        const rawBlob = await exportReport(
          entityName,
          format,
          fileName,
          plan.body,
          branchIds,
          exportSort,
        );
        if (exportSeq !== reportExportRequestSeq) return false;
        blob = await polishReportExportBlob(rawBlob, format, {
          displayHeaders: plan.displayHeaders,
          dateColumns: plan.dateColumns,
          orderedRows: sortedRows,
        });
      }
      if (exportSeq !== reportExportRequestSeq) return false;

      downloadReportFile(blob, fileName, format);
      enqueueSnackbar(i18n.t('reports.exportSuccess'), { variant: 'success' });
      return true;
    } catch (e) {
      if (exportSeq !== reportExportRequestSeq) return false;
      const message =
        e instanceof Error && e.message === REPORT_QUERY_TRANSPORT_ERROR
          ? i18n.t('reports.queryNetworkError')
          : e instanceof Error
            ? e.message
            : i18n.t('reports.exportError');
      enqueueSnackbar(message, { variant: 'error' });
      return false;
    } finally {
      if (exportSeq === reportExportRequestSeq) {
        set({ isExporting: false });
      }
    }
  },

  async loadReportPage(page, pageSize) {
    const { queryContext } = get();
    if (!queryContext) return;

    const requestSeq = ++reportPageRequestSeq;

    reportFetchAbortController?.abort();
    reportFetchAbortController = new AbortController();

    set({
      isLoadingPage: true,
      isAppendingChart: false,
      pagination: { page, pageSize },
    });

    try {
      const { sort } = get();
      const result = await executeReportQuery(queryContext.entityName, queryContext.body, {
        page,
        size: pageSize,
        sort,
        branchIds: queryContext.branchIds,
      });
      if (requestSeq !== reportPageRequestSeq) {
        return;
      }
      get().completeSuccess(result);
    } catch (e) {
      if (requestSeq !== reportPageRequestSeq) {
        return;
      }
      if (e instanceof DOMException && e.name === 'AbortError') {
        set({ isLoadingPage: false });
        return;
      }
      const message =
        e instanceof Error && e.message === REPORT_QUERY_TRANSPORT_ERROR
          ? i18n.t('reports.queryNetworkError')
          : e instanceof Error
            ? e.message
            : i18n.t('reports.loadError');
      get().completeError(message);
    }
  },

  async appendChartPage() {
    const {
      queryContext,
      lastResult,
      isGenerating,
      isLoadingPage,
      isAppendingChart,
      chartExhausted,
      sort,
    } = get();
    if (!queryContext || !lastResult || isGenerating || isLoadingPage || isAppendingChart) {
      return false;
    }

    const prevContent = filterReportContentRowsForUi(lastResult.content ?? []);
    const totalElements = lastResult.totalElements ?? prevContent.length;
    if (chartExhausted || prevContent.length >= totalElements) return false;

    const pageSize = CHART_REPORT_PAGE_SIZE;
    const loadedSize = lastResult.size;
    const loadedNumber = lastResult.number;

    // Если пришли из таблицы с иным pageSize (например 25) — сначала выровнять первую порцию.
    if (loadedSize !== pageSize || typeof loadedNumber !== 'number') {
      await get().loadReportPage(0, pageSize);
      return true;
    }

    // Следующая страница берётся из ответа сервера: часть строк скрывается фильтром
    // анонимных, поэтому считать offset по длине видимого контента нельзя —
    // страницы запрашивались бы повторно (или через одну) и подгрузка зацикливалась.
    const nextPage = loadedNumber + 1;

    const requestSeq = ++reportPageRequestSeq;
    set({ isAppendingChart: true });

    try {
      const result = await executeReportQuery(queryContext.entityName, queryContext.body, {
        page: nextPage,
        size: pageSize,
        sort,
        branchIds: queryContext.branchIds,
      });
      if (requestSeq !== reportPageRequestSeq) {
        set({ isAppendingChart: false });
        return false;
      }

      const rawContent = Array.isArray(result.content) ? result.content : [];
      const pageContent = filterReportContentRowsForUi(rawContent);
      const mergedContent = [...prevContent, ...pageContent];
      const mergedTotal = result.totalElements ?? totalElements;

      set({
        isAppendingChart: false,
        chartExhausted: rawContent.length < pageSize,
        lastResult: {
          ...result,
          content: mergedContent,
          totalElements: mergedTotal,
          number: nextPage,
          size: pageSize,
        },
        loaded: mergedContent.length,
        total: mergedTotal,
        pagination: { page: nextPage, pageSize },
      });
      return true;
    } catch (e) {
      if (requestSeq !== reportPageRequestSeq) return false;
      if (e instanceof DOMException && e.name === 'AbortError') {
        set({ isAppendingChart: false });
        return false;
      }
      set({ isAppendingChart: false });
      const message =
        e instanceof Error && e.message === REPORT_QUERY_TRANSPORT_ERROR
          ? i18n.t('reports.queryNetworkError')
          : e instanceof Error
            ? e.message
            : i18n.t('reports.loadError');
      enqueueSnackbar(message, { variant: 'error' });
      return false;
    }
  },
}));
