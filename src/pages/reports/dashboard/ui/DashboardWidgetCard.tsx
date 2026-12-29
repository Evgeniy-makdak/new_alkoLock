import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import LinkIcon from '@mui/icons-material/Link';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import RefreshIcon from '@mui/icons-material/Refresh';
import { Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';

import { appStore } from '@shared/model/app_store/AppStore';
import { Button, ButtonsType } from '@shared/ui/button';

import { executeReportQuery } from '../../api/reportsApi';
import {
  type ReportDateTimePrecision,
  formatReportTableDateTime,
} from '../../lib/formatReportTableDateTime';
import { finalizeReportCellDisplay } from '../../lib/reportDisplayValue';
import { hydrateReportsComposeFromOpenedQuery } from '../../lib/hydrateReportsComposeFromOpenedQuery';
import {
  buildReportFieldAggregationMap,
  isReportFieldAggregatedForDisplay,
} from '../../lib/reportAggregationDisplay';
import { formatReportCompositeCellValue } from '../../lib/reportEntityCompositeFields';
import {
  DEFAULT_REPORT_PAGE_SIZE,
  reportGenerationStore,
} from '../../model/reportGenerationStore';
import { reportsStore } from '../../model/reportsStore';
import { normalizeChartSpec } from '../../types/chartSpec';
import { normalizeReportViewMode } from '../../types/reportApiTypes';
import { ReportChartCanvas } from '../../ui/ReportChartCanvas';
import {
  planWidgetPreviewColumns,
  resolveOpenReportColumnHeaderLabels,
} from '../lib/resolveOpenReportColumnHeaderLabels';
import { resolveWidgetDateTimeColumnFormats } from '../lib/resolveWidgetColumnHeaderLabels';
import { fetchReportAccesses } from '../api/reportAccessesApi';
import { fetchSavedReportById } from '../api/savedReportsApi';
import { dashboardStore } from '../model/dashboardStore';
import type { DashboardCell, DashboardWidgetBinding } from '../types';

import styles from './Dashboard.module.scss';

/** Как в боковой «Истории»: первая порция + догрузка при скролле вниз. */
const WIDGET_PAGE_SIZE = 25;

/**
 * Есть ли у текущего пользователя право читать отчёт.
 * Автор и пользователь из списка прав — да. Если проверку выполнить нельзя,
 * ячейку не блокируем: запрос отчёта остаётся как раньше.
 */
async function viewerCanReadDashboardReport(reportId: number): Promise<boolean> {
  const state = appStore.getState();
  if (state.isAdmin || Number(state.authId) === 1) return true;
  const userId = Number(state.authId);
  if (!Number.isFinite(userId) || userId <= 0) return true;

  try {
    const report = await fetchSavedReportById(reportId);
    if (report.author?.id === userId) return true;
  } catch {
    // Автор недоступен — проверяем список прав.
  }

  try {
    const accesses = await fetchReportAccesses(reportId);
    return accesses.some((entry) => entry.userId === userId);
  } catch {
    return true;
  }
}

type Props = {
  cell: DashboardCell;
  canEdit: boolean;
  currentReportAlreadyBound?: boolean;
  onBindCurrentReport: () => void;
  onPickSavedReport: () => void;
  onClear: () => void;
  /** Задаётся только у объединённой ячейки. Без поля карточка как раньше. */
  style?: CSSProperties;
  className?: string;
};

export function DashboardWidgetCard({
  cell,
  canEdit,
  currentReportAlreadyBound = false,
  onBindCurrentReport,
  onPickSavedReport,
  onClear,
  style,
  className,
}: Props) {
  const { t } = useTranslation();
  const hasCurrentReport = reportGenerationStore((s) => !!s.queryContext);
  const canBindCurrentReport = hasCurrentReport && !currentReportAlreadyBound;
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [previewRows, setPreviewRows] = useState<Array<Record<string, unknown>>>([]);
  const [dateTimeColumnFormats, setDateTimeColumnFormats] = useState<
    Record<string, ReportDateTimePrecision>
  >({});
  const [totalElements, setTotalElements] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const pageRef = useRef(0);
  const hasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const widget = cell.widget;
  const composeCompositeKeys = useMemo(
    () =>
      Object.keys(widget?.columnHeaderLabels ?? {}).filter((key) => key.includes('__composite')),
    [widget?.columnHeaderLabels],
  );
  const previewColumnPlan = useMemo(
    () => planWidgetPreviewColumns(previewRows, widget?.body, composeCompositeKeys),
    [composeCompositeKeys, previewRows, widget?.body],
  );
  const columns = previewColumnPlan.displayColumnKeys.slice(0, 8);
  const aggregationMap = useMemo(
    () => buildReportFieldAggregationMap(widget?.body.selectedFields),
    [widget?.body.selectedFields],
  );
  const compositeGroupsByKey = useMemo(
    () => new Map(previewColumnPlan.groups.map((group) => [group.compositeKey, group])),
    [previewColumnPlan.groups],
  );

  // Подписи: снимок columnHeaderLabels (если ещё есть) или восстановление из definition
  // (alias + metadata без «Сущность -> ») — иначе после привязки к дашборду «достраиваются»
  // убранные префиксы сущностей (#10).
  const [fallbackLabels, setFallbackLabels] = useState<Record<string, string>>({});
  const ownHeaderLabels = widget?.columnHeaderLabels;
  const hasOwnHeaderLabels =
    !!ownHeaderLabels && Object.values(ownHeaderLabels).some((label) => (label ?? '').trim());
  const headerLabels = hasOwnHeaderLabels ? (ownHeaderLabels ?? {}) : fallbackLabels;

  const resetAndLoadFirstPage = useCallback(
    async (binding: DashboardWidgetBinding) => {
      setLoading(true);
      setError(null);
      setAccessDenied(false);
      setPreviewRows([]);
      pageRef.current = 0;
      hasMoreRef.current = true;
      try {
        if (binding.reportId != null) {
          const canRead = await viewerCanReadDashboardReport(binding.reportId);
          if (!canRead) {
            setAccessDenied(true);
            setPreviewRows([]);
            setTotalElements(0);
            hasMoreRef.current = false;
            setHasMore(false);
            return;
          }
        }
        const result = await executeReportQuery(binding.entityName, binding.body, {
          page: 0,
          size: WIDGET_PAGE_SIZE,
          sort: binding.sort,
          branchIds: binding.branchIds,
        });
        const content = Array.isArray(result?.content)
          ? (result.content as Array<Record<string, unknown>>)
          : [];
        const total = Number(result?.totalElements ?? content.length);
        const totalPages = Number(result?.totalPages ?? 1);
        setPreviewRows(content);
        setTotalElements(Number.isFinite(total) ? total : content.length);
        const more =
          content.length >= WIDGET_PAGE_SIZE &&
          (Number.isFinite(total)
            ? content.length < total
            : Number.isFinite(totalPages)
              ? totalPages > 1
              : true);
        hasMoreRef.current = more;
        setHasMore(more);
        pageRef.current = 0;
      } catch (err) {
        setPreviewRows([]);
        setTotalElements(0);
        hasMoreRef.current = false;
        setHasMore(false);
        setError(
          err instanceof Error
            ? err.message
            : t('reports.dashboard.widgetError', { defaultValue: 'Ошибка загрузки' }),
        );
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  const loadMore = useCallback(
    async (binding: DashboardWidgetBinding) => {
      if (!hasMoreRef.current || loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
      const nextPage = pageRef.current + 1;
      try {
        const result = await executeReportQuery(binding.entityName, binding.body, {
          page: nextPage,
          size: WIDGET_PAGE_SIZE,
          sort: binding.sort,
          branchIds: binding.branchIds,
        });
        const content = Array.isArray(result?.content)
          ? (result.content as Array<Record<string, unknown>>)
          : [];
        const totalPages = Number(result?.totalPages ?? nextPage + 1);
        const total = Number(result?.totalElements);
        setPreviewRows((prev) => {
          const next = [...prev, ...content];
          const more =
            content.length >= WIDGET_PAGE_SIZE &&
            (Number.isFinite(total) ? next.length < total : nextPage + 1 < totalPages);
          hasMoreRef.current = more;
          setHasMore(more);
          return next;
        });
        pageRef.current = nextPage;
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : t('reports.dashboard.widgetError', { defaultValue: 'Ошибка загрузки' }),
        );
      } finally {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (!widget) {
      setPreviewRows([]);
      setError(null);
      setAccessDenied(false);
      setTotalElements(0);
      hasMoreRef.current = false;
      setHasMore(false);
      return;
    }
    void resetAndLoadFirstPage(widget);
  }, [widget, resetAndLoadFirstPage]);

  useEffect(() => {
    if (!widget) {
      setDateTimeColumnFormats((current) => (Object.keys(current).length ? {} : current));
      return;
    }

    setDateTimeColumnFormats({});
    let cancelled = false;
    void resolveWidgetDateTimeColumnFormats(widget.entityName, widget.body).then((formats) => {
      if (!cancelled) setDateTimeColumnFormats(formats);
    });
    return () => {
      cancelled = true;
    };
  }, [widget]);

  useEffect(() => {
    if (!widget || hasOwnHeaderLabels) {
      setFallbackLabels({});
      return;
    }
    let cancelled = false;
    void resolveOpenReportColumnHeaderLabels(
      widget.entityName,
      widget.body,
      widget.columnHeaderLabels,
    ).then((labels) => {
      if (!cancelled) setFallbackLabels(labels);
    });
    return () => {
      cancelled = true;
    };
  }, [widget, hasOwnHeaderLabels]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !widget) return;
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) {
      void loadMore(widget);
    }
  }, [widget, loadMore]);

  const openFullReport = useCallback(() => {
    if (!widget || accessDenied) return;
    const viewMode = normalizeReportViewMode(widget.preferredViewMode);
    const chartSpec = widget.chartSpec
      ? normalizeChartSpec(widget.chartSpec)
      : reportsStore.getState().chartSpec;
    const binding = widget;
    const originDashboardId = dashboardStore.getState().selectedId;
    // Сразу убрать предыдущий полный отчёт: иначе на вкладке сначала виден старый результат.
    reportGenerationStore.getState().beginOpenDashboardFullReport();
    const savedReportName = (binding.title || binding.entityName || '').trim();
    if (savedReportName) {
      reportGenerationStore.setState({ openedSavedReportName: savedReportName });
    }
    reportsStore.getState().setViewMode(viewMode);
    if (viewMode === 'chart') {
      reportsStore.getState().setChartSpec(chartSpec);
    }
    if (originDashboardId) {
      dashboardStore.getState().setFullReportReturnDashboardId(originDashboardId);
    }
    dashboardStore.getState().setFullReportReturnToSavedReports(false);
    dashboardStore.getState().setWorkspaceTab('reports');
    void (async () => {
      try {
        // Подписи/порядок как у исходного отчёта: alias из definition + metadata.
        const columnHeaderLabels = await resolveOpenReportColumnHeaderLabels(
          binding.entityName,
          binding.body,
          binding.columnHeaderLabels,
        );
        // Compose-store: сущность/фильтры/состав — иначе «Редактировать» как пустой create.
        await hydrateReportsComposeFromOpenedQuery({
          entityName: binding.entityName,
          body: binding.body,
          columnHeaderLabels,
          sort: binding.sort ?? [],
        });
        reportGenerationStore.getState().setQueryContext({
          entityName: binding.entityName,
          body: binding.body,
          sort: binding.sort ?? [],
          branchIds: binding.branchIds,
          columnHeaderLabels,
          branchOffices: binding.branchOffices,
          chartSpec: viewMode === 'chart' ? chartSpec : undefined,
          savedReportId: binding.reportId,
          savedReportName: (binding.title || binding.entityName || '').trim() || undefined,
          savedReportEntityName: binding.entityName,
          savedDashboardId: originDashboardId ?? undefined,
        });
        await reportGenerationStore.getState().loadReportPage(0, DEFAULT_REPORT_PAGE_SIZE);
      } catch {
        reportGenerationStore.setState({ isLoadingPage: false });
      }
    })();
  }, [widget, accessDenied]);

  const isChartWidget =
    !!widget && normalizeReportViewMode(widget.preferredViewMode) === 'chart';
  const widgetChartSpec = useMemo(
    () => normalizeChartSpec(widget?.chartSpec),
    [widget?.chartSpec],
  );

  const empty = !widget;

  const headerTitle = useMemo(() => {
    if (!widget) return t('reports.dashboard.emptyCell', { defaultValue: 'Пустая ячейка' });
    return widget.title || widget.entityName;
  }, [widget, t]);

  return (
    <div
      className={`${styles.cell} ${empty ? '' : styles.cellFilled}${className ? ` ${className}` : ''}`}
      style={style}>
      <div className={styles.cellHeader}>
        <Typography
          variant="subtitle2"
          noWrap
          title={headerTitle}
          sx={widget ? { fontSize: '1.2rem' } : undefined}>
          {headerTitle}
        </Typography>
        <Box sx={{ display: 'inline-flex', gap: 0.5 }}>
          {widget && !accessDenied ? (
            <Tooltip
              title={t('reports.dashboard.openFullReport', {
                defaultValue: 'Открыть полный отчёт',
              })}>
              <IconButton
                size="small"
                onClick={openFullReport}
                aria-label={t('reports.dashboard.openFullReport', {
                  defaultValue: 'Открыть полный отчёт',
                })}>
                <OpenInNewIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          ) : null}
          {widget ? (
            <Tooltip title={t('reports.dashboard.refreshWidget', { defaultValue: 'Обновить' })}>
              <span>
                <IconButton
                  size="small"
                  disabled={loading}
                  onClick={() => void resetAndLoadFirstPage(widget)}>
                  <RefreshIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          ) : null}
          {canEdit && !widget ? (
            <Tooltip
              title={
                currentReportAlreadyBound
                  ? t('reports.dashboard.reportAlreadyAdded', {
                      defaultValue: 'Отчет уже добавлен',
                    })
                  : hasCurrentReport
                    ? t('reports.dashboard.bindCurrent', {
                        defaultValue: 'Привязать текущий отчёт',
                      })
                    : t('reports.dashboard.bindNeedReport', {
                        defaultValue: 'Сначала сформируйте отчёт во вкладке «Отчёты»',
                      })
              }>
              <span>
                <IconButton
                  size="small"
                  disabled={!canBindCurrentReport}
                  onClick={onBindCurrentReport}
                  aria-label={t('reports.dashboard.bindCurrent', {
                    defaultValue: 'Привязать текущий отчёт',
                  })}>
                  <LinkIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          ) : null}
          {canEdit && widget ? (
            <Tooltip title={t('reports.dashboard.clearWidget', { defaultValue: 'Отвязать отчёт' })}>
              <IconButton
                size="small"
                onClick={onClear}
                aria-label={t('reports.dashboard.clearWidget', { defaultValue: 'Отвязать' })}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          ) : null}
        </Box>
      </div>
      {!empty && !loading && !error && !accessDenied && previewRows.length > 0 ? (
        <div className={styles.widgetMeta}>
          <Typography variant="caption" color="text.secondary">
            {t('reports.dashboard.widgetLoaded', {
              defaultValue: 'Показано {{shown}} из {{total}}',
            })
              .replace('{{shown}}', String(previewRows.length))
              .replace('{{total}}', String(totalElements || previewRows.length))}
          </Typography>
        </div>
      ) : null}
      <div
        className={`${styles.cellBody} ${loading ? styles.cellBodyLoading : ''}`}
        ref={scrollRef}
        onScroll={handleScroll}>
        {empty ? (
          <div className={styles.cellEmptyHint}>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {t('reports.dashboard.emptyCellHint', {
                defaultValue: 'Разместите виджет отчёта в этой ячейке',
              })}
            </Typography>
            {canEdit ? (
              <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', flexWrap: 'wrap' }}>
                <Button
                  typeButton={ButtonsType.action}
                  disabled={!canBindCurrentReport}
                  onClick={onBindCurrentReport}>
                  {t('reports.dashboard.bindCurrent', { defaultValue: 'Привязать текущий отчёт' })}
                </Button>
                <Button typeButton={ButtonsType.action} onClick={onPickSavedReport}>
                  {t('reports.dashboard.bindSaved', { defaultValue: 'Выбрать из сохранённых' })}
                </Button>
              </Box>
            ) : null}
          </div>
        ) : accessDenied ? (
          <Typography variant="body2" color="text.secondary">
            {t('reports.dashboard.widgetNoAccess', {
              defaultValue: 'Нет прав доступа к отчёту',
            })}
          </Typography>
        ) : loading ? (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              minHeight: 120,
            }}>
            <CircularProgress size={28} />
          </Box>
        ) : error ? (
          <Typography variant="body2" color="error">
            {error}
          </Typography>
        ) : previewRows.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('reports.dashboard.widgetNoData', {
              defaultValue: 'Нет данных для предпросмотра',
            })}
          </Typography>
        ) : (
          <>
            {isChartWidget ? (
              <ReportChartCanvas
                rows={previewRows}
                spec={widgetChartSpec}
                groupBy={widget?.body.groupBy}
                height={Math.max(220, previewRows.length > 12 ? 320 : 260)}
                compact
              />
            ) : (
              <table className={styles.widgetPreviewTable}>
                <thead>
                  <tr>
                    {columns.map((col) => {
                      const headerText = (headerLabels[col] ?? '').trim() || col;
                      return (
                        <th key={col} title={headerText}>
                          {headerText}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row, index) => (
                    <tr key={index}>
                      {columns.map((col) => {
                        const compositeGroup = compositeGroupsByKey.get(col);
                        const value = compositeGroup
                          ? formatReportCompositeCellValue(compositeGroup, row)
                          : row[col];
                        const precision = dateTimeColumnFormats[col];
                        const isAggregatedNumber =
                          typeof value === 'number' &&
                          isReportFieldAggregatedForDisplay(col, aggregationMap);
                        const displayValue =
                          precision && !isAggregatedNumber
                            ? formatReportTableDateTime(value, precision)
                            : formatCell(value);
                        return <td key={col}>{finalizeReportCellDisplay(displayValue)}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {loadingMore ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }}>
                <CircularProgress size={20} />
              </Box>
            ) : null}
            {!hasMore && previewRows.length > 0 ? (
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: 'block', textAlign: 'center', py: 0.5 }}>
                {t('reports.dashboard.widgetEnd', { defaultValue: 'Все строки загружены' })}
              </Typography>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function formatCell(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}
