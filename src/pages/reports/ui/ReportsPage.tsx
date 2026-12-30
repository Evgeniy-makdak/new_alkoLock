import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enqueueSnackbar } from 'notistack';

import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import {
  Button as MuiButton,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Tab,
  Tabs,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';

import { PageWrapper } from '@layout/page_wrapper';
import {
  applyNavbarBranchChange,
  restoreNavbarBranchSelect,
  setNavbarBranchChangeGuard,
} from '@features/nav_bar_branch_select/model/navbarBranchChangeGuard';
import type { ReportExportFormat } from '@pages/reports/api/reportsApi';
import {
  fetchSavedReportById,
  isDuplicateReportNameError,
} from '@pages/reports/dashboard/api/savedReportsApi';
import {
  allotmentDefinitionToQueryRequest,
  pageableSortToReportSortParams,
  resolveReportEntityName,
} from '@pages/reports/dashboard/lib/mapAllotmentToWidget';
import { resolveOpenReportColumnHeaderLabels } from '@pages/reports/dashboard/lib/resolveOpenReportColumnHeaderLabels';
import {
  dashboardStore,
  retargetSavedReportLocally,
  takeDashboardReportSyncError,
} from '@pages/reports/dashboard/model/dashboardStore';
import type { ReportDashboardAllotmentReport } from '@pages/reports/dashboard/types';
import { DashboardReportNameDialog } from '@pages/reports/dashboard/ui/DashboardReportNameDialog';
import { ReportsDashboardsPanel } from '@pages/reports/dashboard/ui/ReportsDashboardsPanel';
import { createSavedReportFromEditor } from '@pages/reports/lib/createSavedReportFromEditor';
import { renameSavedReportPersist } from '@pages/reports/lib/replaceSavedReport';
import {
  canCreateSavedReport,
  canUpdateSavedReport,
} from '@pages/reports/lib/savedReportEditorRights';
import { hydrateReportsComposeFromOpenedQuery } from '@pages/reports/lib/hydrateReportsComposeFromOpenedQuery';
import {
  clearTextSelectionOnDoubleClick,
  preventMultiClickTextSelection,
  reportToolbarSelectNoTextSelectSx,
} from '@pages/reports/lib/preventReportSelectTextSelect';
import { resetReportsTablePaginationStorage } from '@pages/reports/lib/resetReportsTablePaginationStorage';
import {
  DEFAULT_REPORT_PAGE_SIZE,
  reportGenerationStore,
  type ReportQueryContext,
} from '@pages/reports/model/reportGenerationStore';
import { reportsStore } from '@pages/reports/model/reportsStore';
import { createDefaultChartSpec } from '@pages/reports/types/chartSpec';
import { TableHeaderEndToolbar } from '@shared/components/table_header_wrapper/ui/TableHeaderEndToolbar';
import { getToolbarSecondaryButtonSx } from '@shared/lib/toolbarCircleAddButtonSx';
import { appStore, type SelectedBranchState } from '@shared/model/app_store/AppStore';
import { Refetch } from '@shared/ui/refetch/Refetch';
import { ResetFilters } from '@shared/ui/reset_filters/ResetFilters';
import { breakpoints } from '@widgets/nav_bar/breakpoints';

import styles from './Reports.module.scss';
import { ReportAiComposeDialog } from './ReportAiComposeDialog';
import { ReportBranchSwitchDialog } from './ReportBranchSwitchDialog';
import { ReportComposeModal, type ReportComposeModalMode } from './ReportComposeModal';
import { ReportGeneratingOverlay } from './ReportGeneratingOverlay';
import { ReportSaveFileDialog } from './ReportSaveFileDialog';
import { ReportsResultsView } from './ReportsResultsView';
import { ReportsSavedReportsPanel } from './ReportsSavedReportsPanel';
import { ReportsViewModeSelect } from './ReportsViewModeSelect';

/** AI-отчёт по описанию (NL → черновик → отрисовка). */
const SHOW_REPORT_AI_COMPOSE_UI = true;

/** Снимок сформированного отчёта: «Сохранить» активно только если он изменился. */
function savedReportEditorFingerprint(ctx: ReportQueryContext | null | undefined): string {
  if (!ctx) return '';
  return JSON.stringify({
    entityName: ctx.entityName,
    body: ctx.body,
    sort: ctx.sort ?? [],
  });
}

/** Первая порция при редактировании сохранённого отчёта из списка. */
const SAVED_REPORT_EDIT_PAGE_SIZE = 100;

function parseSavedReportDefinition(definition: unknown): Record<string, unknown> | null {
  if (definition && typeof definition === 'object' && !Array.isArray(definition)) {
    return definition as Record<string, unknown>;
  }
  if (typeof definition !== 'string' || !definition.trim()) return null;
  try {
    const parsed = JSON.parse(definition) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeSavedReportForQuery(
  report: ReportDashboardAllotmentReport,
): ReportDashboardAllotmentReport {
  const definition = parseSavedReportDefinition(report.definition);
  if (!definition) return report;
  return { ...report, definition: definition as ReportDashboardAllotmentReport['definition'] };
}

export function ReportsPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const createReportButtonSx = useMemo(() => getToolbarSecondaryButtonSx(theme), [theme]);
  const isMobile = useMediaQuery(breakpoints.mobile);
  const isTablet = useMediaQuery(breakpoints.tablet);

  const workspaceTab = dashboardStore((s) => s.workspaceTab);
  const setWorkspaceTab = dashboardStore((s) => s.setWorkspaceTab);
  const fullReportReturnDashboardId = dashboardStore((s) => s.fullReportReturnDashboardId);
  const returnToDashboardFromFullReport = dashboardStore(
    (s) => s.returnToDashboardFromFullReport,
  );
  const fullReportReturnToSavedReports = dashboardStore((s) => s.fullReportReturnToSavedReports);
  const returnToSavedReportsFromFullReport = dashboardStore(
    (s) => s.returnToSavedReportsFromFullReport,
  );
  const isDashboardsTab = workspaceTab === 'dashboards';
  const isSavedReportsTab = workspaceTab === 'savedReports';
  const showReturnToDashboard = workspaceTab === 'reports' && !!fullReportReturnDashboardId;
  const showReturnToSavedReports =
    workspaceTab === 'reports' && fullReportReturnToSavedReports && !fullReportReturnDashboardId;

  const loadEntities = reportsStore((s) => s.loadEntities);
  const resetFilters = reportsStore((s) => s.resetFilters);
  const setSelectedEntityName = reportsStore((s) => s.setSelectedEntityName);

  const isGenerating = reportGenerationStore((s) => s.isGenerating);
  const isExporting = reportGenerationStore((s) => s.isExporting);
  const queryContext = reportGenerationStore((s) => s.queryContext);
  const lastResult = reportGenerationStore((s) => s.lastResult);
  const isLoadingPage = reportGenerationStore((s) => s.isLoadingPage);
  const openedSavedReportName = reportGenerationStore((s) => s.openedSavedReportName);
  const [composeModalOpen, setComposeModalOpen] = useState(false);
  const [composeModalMode, setComposeModalMode] = useState<ReportComposeModalMode>('create');
  const isEditingReport = composeModalOpen && composeModalMode === 'edit';
  const [aiComposeOpen, setAiComposeOpen] = useState(false);
  const [saveFileDialogOpen, setSaveFileDialogOpen] = useState(false);
  const [savingDashboardReport, setSavingDashboardReport] = useState(false);
  const [saveNameDialogOpen, setSaveNameDialogOpen] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [canUpdateOpenedReport, setCanUpdateOpenedReport] = useState(false);
  const [savedReportBaseline, setSavedReportBaseline] = useState<string | null>(null);
  const savedReportBaselineIdRef = useRef<number | null>(null);
  const permissions = appStore((s) => s.permissions);
  const isAdmin = appStore((s) => s.isAdmin);
  const authId = appStore((s) => s.authId);
  const [exportFormat, setExportFormat] = useState<ReportExportFormat>('CSV');
  const [branchSwitchDialogOpen, setBranchSwitchDialogOpen] = useState(false);
  const [pendingBranchSwitch, setPendingBranchSwitch] = useState<SelectedBranchState | null>(
    null,
  );
  const hasDisplayableReportRef = useRef(false);
  const skipReportBranchModalRef = useRef(false);
  const selectedBranchIdRef = useRef<SelectedBranchState['id'] | undefined>(undefined);
  /** Очистка текущего отчёта без модалки (смена филиала при закрытой вкладке «Отчёты»). */
  const clearReportRef = useRef<() => void>(() => {});

  const selectedBranchId = appStore((s) => s.selectedBranchState?.id);

  const hasDisplayableReport = !!queryContext && !!lastResult;
  const savedReportTitle =
    queryContext?.savedReportId != null
      ? queryContext.savedReportName?.trim() || ''
      : isLoadingPage
        ? openedSavedReportName?.trim() || ''
        : '';
  hasDisplayableReportRef.current = hasDisplayableReport;
  skipReportBranchModalRef.current = workspaceTab !== 'reports';
  selectedBranchIdRef.current = selectedBranchId;
  const canSaveReportToFile = hasDisplayableReport && !isGenerating && !isExporting;
  const canRefreshReport = hasDisplayableReport && !isGenerating && !isExporting;
  const openedSavedReportId = queryContext?.savedReportId;
  const canCreateReport = canCreateSavedReport();
  const showSaveReportButton =
    hasDisplayableReport &&
    (openedSavedReportId != null ? canUpdateOpenedReport : canCreateReport);
  const savedReportFingerprint = savedReportEditorFingerprint(queryContext);
  const savedReportHasChanges =
    openedSavedReportId == null ||
    (savedReportBaseline != null && savedReportFingerprint !== savedReportBaseline);
  const canSaveDashboardReport =
    showSaveReportButton &&
    !isGenerating &&
    !savingDashboardReport &&
    savedReportHasChanges;

  const handleSaveReportToFile = useCallback(() => {
    if (!canSaveReportToFile) return;
    setSaveFileDialogOpen(true);
  }, [canSaveReportToFile]);

  const handleSaveDashboardReport = useCallback(async () => {
    const ctx = reportGenerationStore.getState().queryContext;
    if (!ctx || savingDashboardReport) return;
    if (ctx.savedReportId == null) {
      if (!canCreateSavedReport()) return;
      setSaveNameDialogOpen(true);
      return;
    }
    if (
      savedReportBaseline == null ||
      (savedReportBaselineIdRef.current === ctx.savedReportId &&
        savedReportEditorFingerprint(ctx) === savedReportBaseline)
    ) {
      return;
    }
    if (!(await canUpdateSavedReport(ctx.savedReportId))) return;
    setSavingDashboardReport(true);
    try {
      const saved = await dashboardStore.getState().syncOpenedFullReportToDashboards(ctx);
      if (!saved) {
        enqueueSnackbar(
          takeDashboardReportSyncError() ||
            t('reports.dashboard.saveDashboardReportFailed', {
              defaultValue: 'Не удалось сохранить отчёт',
            }),
          { variant: 'error' },
        );
      } else {
        const nextContext = reportGenerationStore.getState().queryContext;
        savedReportBaselineIdRef.current = nextContext?.savedReportId ?? ctx.savedReportId ?? null;
        setSavedReportBaseline(savedReportEditorFingerprint(nextContext));
      }
    } finally {
      setSavingDashboardReport(false);
    }
  }, [savedReportBaseline, savingDashboardReport, t]);

  const handleCreateSavedReport = useCallback(
    async (name: string) => {
      const ctx = reportGenerationStore.getState().queryContext;
      if (!ctx || ctx.savedReportId != null) return 'Не удалось сохранить отчёт';
      const result = await createSavedReportFromEditor(ctx, name);
      if ('error' in result) return result.error;
      const nextContext = {
        ...ctx,
        savedReportId: result.id,
        savedReportName: name.trim(),
        savedReportEntityName: ctx.entityName,
      };
      reportGenerationStore.getState().setQueryContext(nextContext);
      savedReportBaselineIdRef.current = result.id;
      setSavedReportBaseline(savedReportEditorFingerprint(nextContext));
      return null;
    },
    [],
  );

  const handleRefreshReport = useCallback(() => {
    if (!canRefreshReport || !queryContext) return;
    const { pagination } = reportGenerationStore.getState();
    reportGenerationStore.getState().loadReportPage(0, pagination.pageSize);
  }, [canRefreshReport, queryContext]);

  const renderExportControls = () => (
    <>
      {hasDisplayableReport ? (
        <ReportsViewModeSelect disabled={isGenerating || isExporting} />
      ) : null}
      <FormControl
        size="small"
        sx={{ minWidth: 100, ...reportToolbarSelectNoTextSelectSx }}
        onDoubleClick={clearTextSelectionOnDoubleClick}>
        <InputLabel id="report-export-format-label">{t('reports.format')}</InputLabel>
        <Select
          labelId="report-export-format-label"
          value={exportFormat}
          label={t('reports.format')}
          disabled={isGenerating || isExporting}
          onChange={(e) => setExportFormat(e.target.value as ReportExportFormat)}>
          <MenuItem value="CSV">CSV</MenuItem>
          <MenuItem value="XLS">XLS</MenuItem>
          <MenuItem value="PDF">PDF</MenuItem>
        </Select>
      </FormControl>
      <MuiButton
        variant="contained"
        size="small"
        disabled={!canSaveReportToFile}
        onClick={handleSaveReportToFile}
        sx={createReportButtonSx}>
        {t('reports.exportReport', { defaultValue: 'Выгрузить' })}
      </MuiButton>
    </>
  );

  useEffect(() => {
    void loadEntities();
  }, [loadEntities]);

  const handleResetFilters = useCallback(() => {
    const { pagination } = reportGenerationStore.getState();
    resetReportsTablePaginationStorage(pagination.pageSize);
    resetFilters();
    setSelectedEntityName(null);
    reportGenerationStore.getState().clearResults();
    // Сбросить и режим графиков: иначе после очистки результатов остаётся
    // chartsArea с боковой панелью настроек графика от прежнего отчёта.
    reportsStore.getState().setViewMode('table');
    reportsStore.getState().setChartSpec(createDefaultChartSpec());
  }, [resetFilters, setSelectedEntityName]);
  clearReportRef.current = handleResetFilters;

  const openComposeModalForCreate = useCallback(() => {
    if (reportGenerationStore.getState().isGenerating) return;
    setComposeModalMode('create');
    setComposeModalOpen(true);
  }, []);

  const openSavedReportFull = useCallback(
    async (reportId: number, options?: { edit?: boolean }) => {
      if (reportGenerationStore.getState().isGenerating) return;
      const loaded = normalizeSavedReportForQuery(await fetchSavedReportById(reportId));
      const entityName = resolveReportEntityName(loaded);
      const body = allotmentDefinitionToQueryRequest(loaded.definition);
      if (!entityName || !body) {
        throw new Error(t('reports.loadError'));
      }
      const definitionRecord = parseSavedReportDefinition(loaded.definition);
      const sort = pageableSortToReportSortParams(definitionRecord?.pageableDto);
      const savedReportName = loaded.name?.trim() || entityName;
      const pageSize = options?.edit ? SAVED_REPORT_EDIT_PAGE_SIZE : DEFAULT_REPORT_PAGE_SIZE;

      reportGenerationStore.getState().beginOpenDashboardFullReport();
      reportGenerationStore.setState({ openedSavedReportName: savedReportName });
      reportsStore.getState().setViewMode('table');
      dashboardStore.getState().setFullReportReturnDashboardId(null);
      dashboardStore.getState().setFullReportReturnToSavedReports(true);
      dashboardStore.getState().setWorkspaceTab('reports');

      try {
        const columnHeaderLabels = await resolveOpenReportColumnHeaderLabels(entityName, body);
        await hydrateReportsComposeFromOpenedQuery({
          entityName,
          body,
          columnHeaderLabels,
          sort,
        });
        reportGenerationStore.getState().setQueryContext({
          entityName,
          body,
          sort,
          columnHeaderLabels,
          savedReportId: loaded.id,
          savedReportName,
          savedReportEntityName: entityName,
        });
        await reportGenerationStore.getState().loadReportPage(0, pageSize);
        if (!reportGenerationStore.getState().queryContext) {
          throw new Error(t('reports.loadError'));
        }
        if (options?.edit) {
          setComposeModalMode('edit');
          setComposeModalOpen(true);
        }
      } catch (error) {
        reportGenerationStore.getState().clearResults();
        dashboardStore.getState().setFullReportReturnToSavedReports(false);
        dashboardStore.getState().setWorkspaceTab('savedReports');
        throw error;
      }
    },
    [t],
  );

  const openSavedReportForEdit = useCallback(
    (reportId: number) => openSavedReportFull(reportId, { edit: true }),
    [openSavedReportFull],
  );

  const openComposeModalForEdit = useCallback(() => {
    if (reportGenerationStore.getState().isGenerating) return;
    const ctx = reportGenerationStore.getState().queryContext;
    if (!ctx) return;
    const store = reportsStore.getState();
    // Гидратация только если store пуст/другая сущность (открытие с дашборда).
    // Иначе повторный restore затирает живой compose и может заблокировать «Сформировать».
    const needsHydrate =
      store.selectedEntityName !== ctx.entityName || store.metadata?.entityName !== ctx.entityName;
    void (async () => {
      if (needsHydrate) {
        await hydrateReportsComposeFromOpenedQuery({
          entityName: ctx.entityName,
          body: ctx.body,
          columnHeaderLabels: ctx.columnHeaderLabels,
          sort: ctx.sort,
        });
      }
      setComposeModalMode('edit');
      setComposeModalOpen(true);
    })();
  }, []);

  const openAiComposeDialog = useCallback(() => {
    if (reportGenerationStore.getState().isGenerating) return;
    setAiComposeOpen(true);
  }, []);

  const handleAiOpenEditor = useCallback(() => {
    setComposeModalMode('edit');
    setComposeModalOpen(true);
  }, []);

  /** Сохранённый отчёт перезаписывается только кнопкой «Сохранить». */
  const handleReportFormed = useCallback(() => {
    // «Сформировать» оставляет результат в редакторе. Запись на бэк — по «Сохранить».
  }, []);

  useEffect(() => {
    if (openedSavedReportId == null) {
      savedReportBaselineIdRef.current = null;
      setSavedReportBaseline(null);
      return;
    }
    // Пока отчёт грузится, baseline ещё не фиксируем: иначе поздняя нормализация sort
    // включит «Сохранить» без правок пользователя.
    if (!hasDisplayableReport || isLoadingPage || isGenerating) return;
    if (savedReportBaselineIdRef.current === openedSavedReportId) return;
    savedReportBaselineIdRef.current = openedSavedReportId;
    setSavedReportBaseline(savedReportEditorFingerprint(queryContext));
  }, [
    openedSavedReportId,
    hasDisplayableReport,
    isLoadingPage,
    isGenerating,
    queryContext,
  ]);

  useEffect(() => {
    let cancelled = false;
    if (openedSavedReportId == null) {
      setCanUpdateOpenedReport(false);
      return;
    }
    setCanUpdateOpenedReport(false);
    void canUpdateSavedReport(openedSavedReportId).then((allowed) => {
      if (!cancelled) setCanUpdateOpenedReport(allowed);
    });
    return () => {
      cancelled = true;
    };
  }, [openedSavedReportId, permissions, isAdmin, authId]);

  useEffect(() => {
    // Вход на вкладку «Отчёты» в навбаре открывает подвкладку «Дашборды».
    dashboardStore.getState().setWorkspaceTab('dashboards');
  }, []);

  useEffect(() => {
    setNavbarBranchChangeGuard((next) => {
      if (String(next.id) === String(selectedBranchIdRef.current ?? '')) return false;
      // Вкладка «Отчёты» закрыта («Дашборды» / список сохранённых): очищаем без модалки.
      if (skipReportBranchModalRef.current) {
        const hasOpenedReport =
          hasDisplayableReportRef.current ||
          Boolean(reportGenerationStore.getState().queryContext);
        if (hasOpenedReport) clearReportRef.current();
        return false;
      }
      // Модалка только если отчёт открыт в основном окне вкладки «Отчёты».
      if (!hasDisplayableReportRef.current) return false;
      setPendingBranchSwitch(next);
      setBranchSwitchDialogOpen(true);
      return true;
    });
    return () => {
      // Вкладка «Отчёты» не активна (пользователь на другом разделе приложения):
      // смену филиала не подтверждаем модалкой, а очищаем текущий отчёт без неё.
      setNavbarBranchChangeGuard((next) => {
        const currentBranchId = appStore.getState().selectedBranchState?.id;
        if (String(next.id) === String(currentBranchId ?? '')) return false;
        if (reportGenerationStore.getState().queryContext) {
          clearReportRef.current();
        }
        return false;
      });
    };
  }, []);

  const handleBranchSwitchCancel = useCallback(() => {
    setPendingBranchSwitch(null);
    setBranchSwitchDialogOpen(false);
    restoreNavbarBranchSelect();
  }, []);

  const handleBranchSwitchConfirm = useCallback(() => {
    if (!pendingBranchSwitch) return;
    const generation = reportGenerationStore.getState();
    if (generation.isGenerating) generation.abortRun();
    handleResetFilters();
    applyNavbarBranchChange(pendingBranchSwitch);
    setPendingBranchSwitch(null);
    setBranchSwitchDialogOpen(false);
  }, [handleResetFilters, pendingBranchSwitch]);

  const isCompactHeader = isMobile || isTablet;

  return (
    <>
      {isMobile || isTablet ? <div style={{ height: '50px' }} /> : null}
      <PageWrapper>
        <div className={styles.wrapper}>
          <div className={styles.pageHeader}>
            <div className={styles.pageHeaderBar}>
              <Typography component="h1" className={styles.title} sx={{ color: 'text.primary' }}>
                {isCompactHeader ? t('nav.reports') : t('reports.pageTitle')}
              </Typography>
              {/* Тема — переключатель виден и на вкладке «Дашборды» (без фильтров/сброса он рендерит только ThemeToggleControl) */}
              {!isMobile ? (
                <div className={styles.headerActions}>
                  <TableHeaderEndToolbar />
                </div>
              ) : null}
            </div>
            <Tabs
              value={workspaceTab}
              onChange={(_, value) => {
                // Ручной уход с «Отчёты» — сбрасываем контекст возврата к дашборду.
                if (value !== 'reports') {
                  if (fullReportReturnDashboardId) {
                    dashboardStore.getState().setFullReportReturnDashboardId(null);
                  }
                  if (fullReportReturnToSavedReports) {
                    dashboardStore.getState().setFullReportReturnToSavedReports(false);
                  }
                }
                setWorkspaceTab(value);
              }}
              sx={{ px: 2, minHeight: 40 }}
              variant={isMobile ? 'fullWidth' : 'standard'}>
              <Tab
                value="dashboards"
                label={t('reports.dashboard.tabDashboards', 'Дашборды')}
                sx={{ textTransform: 'none', minHeight: 40 }}
              />
              <Tab
                value="savedReports"
                label={t('reports.dashboard.savedReportsTitle', {
                  defaultValue: 'Сохранённые отчёты',
                })}
                sx={{ textTransform: 'none', minHeight: 40 }}
              />
              <Tab
                value="reports"
                label={t('reports.dashboard.tabEditor', { defaultValue: 'Редактор' })}
                sx={{ textTransform: 'none', minHeight: 40 }}
              />
            </Tabs>
          </div>

          {isDashboardsTab ? (
            <div
              className={styles.tableArea}
              style={{ padding: '8px 16px 16px', overflow: 'auto' }}>
              <ReportsDashboardsPanel />
            </div>
          ) : isSavedReportsTab ? (
            <div className={styles.tableArea}>
              <ReportsSavedReportsPanel
                onOpen={openSavedReportFull}
                onEdit={openSavedReportForEdit}
              />
            </div>
          ) : (
            <>
              <div
                className={styles.reportToolbar}
                style={{
                  padding: '8px var(--table-page-content-inset-inline, 16px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  flexWrap: 'wrap',
                  flexShrink: 0,
                  userSelect: 'none',
                }}
                onMouseDown={preventMultiClickTextSelection}
                onDoubleClick={clearTextSelectionOnDoubleClick}>
                <div style={{ display: 'flex', alignItems: 'center', minWidth: 0, gap: 8 }}>
                  {showReturnToDashboard ? (
                    <Tooltip
                      title={t('reports.dashboard.backToDashboard', {
                        defaultValue: 'Назад к дашборду',
                      })}>
                      <IconButton
                        size="small"
                        onClick={returnToDashboardFromFullReport}
                        aria-label={t('reports.dashboard.backToDashboard', {
                          defaultValue: 'Назад к дашборду',
                        })}>
                        <ArrowBackIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  ) : showReturnToSavedReports ? (
                    <Tooltip
                      title={t('reports.savedReports.backToList', {
                        defaultValue: 'Назад к списку отчётов',
                      })}>
                      <IconButton
                        size="small"
                        onClick={returnToSavedReportsFromFullReport}
                        aria-label={t('reports.savedReports.backToList', {
                          defaultValue: 'Назад к списку отчётов',
                        })}>
                        <ArrowBackIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  ) : null}
                  {savedReportTitle ? (
                    <Typography
                      noWrap
                      title={savedReportTitle}
                      sx={{ fontSize: '1.2rem', fontWeight: 600, minWidth: 0 }}>
                      {savedReportTitle}
                    </Typography>
                  ) : null}
                  {savedReportTitle && openedSavedReportId != null && canUpdateOpenedReport ? (
                    <Tooltip
                      title={t('reports.savedReports.rename', { defaultValue: 'Переименовать' })}>
                      <IconButton
                        size="small"
                        onClick={() => setRenameDialogOpen(true)}
                        aria-label={t('reports.savedReports.rename', {
                          defaultValue: 'Переименовать',
                        })}>
                        <DriveFileRenameOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  ) : null}
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: '8px',
                    flexWrap: 'wrap',
                  }}>
                  {renderExportControls()}
                  {showSaveReportButton ? (
                    <MuiButton
                      variant="contained"
                      size="small"
                      disabled={!canSaveDashboardReport}
                      onClick={() => void handleSaveDashboardReport()}
                      sx={createReportButtonSx}>
                      {t('common.save', { defaultValue: 'Сохранить' })}
                    </MuiButton>
                  ) : null}
                  {hasDisplayableReport ? (
                    <MuiButton
                      variant="contained"
                      size="small"
                      startIcon={<EditOutlinedIcon />}
                      disabled={isGenerating}
                      onClick={openComposeModalForEdit}
                      sx={createReportButtonSx}>
                      {t('reports.editReport')}
                    </MuiButton>
                  ) : null}
                  {SHOW_REPORT_AI_COMPOSE_UI ? (
                    <MuiButton
                      variant="contained"
                      size="small"
                      startIcon={<AutoAwesomeOutlinedIcon />}
                      disabled={isGenerating}
                      onClick={openAiComposeDialog}
                      sx={createReportButtonSx}>
                      {t('reports.aiComposeOpen')}
                    </MuiButton>
                  ) : null}
                  {!isEditingReport ? (
                    <MuiButton
                      variant="contained"
                      size="small"
                      startIcon={<AddIcon />}
                      disabled={isGenerating}
                      onClick={openComposeModalForCreate}
                      sx={createReportButtonSx}>
                      {t('reports.createNewReport')}
                    </MuiButton>
                  ) : null}
                  <ResetFilters reset={handleResetFilters} />
                  <Refetch
                    onClick={handleRefreshReport}
                    disabled={!canRefreshReport}
                  />
                </div>
              </div>

              <div
                className={[
                  styles.tableArea,
                  isGenerating ? styles.tableAreaGenerating : '',
                ]
                  .filter(Boolean)
                  .join(' ')}>
                {isGenerating ? <ReportGeneratingOverlay /> : null}
                <ReportsResultsView />
              </div>
            </>
          )}
        </div>
      </PageWrapper>

      <ReportComposeModal
        open={composeModalOpen}
        mode={composeModalMode}
        onClose={() => setComposeModalOpen(false)}
        onReportFormed={handleReportFormed}
      />

      {SHOW_REPORT_AI_COMPOSE_UI ? (
        <ReportAiComposeDialog
          open={aiComposeOpen}
          onClose={() => setAiComposeOpen(false)}
          onOpenEditor={handleAiOpenEditor}
        />
      ) : null}

      <ReportSaveFileDialog
        open={saveFileDialogOpen}
        exportFormat={exportFormat}
        onClose={() => setSaveFileDialogOpen(false)}
      />

      <DashboardReportNameDialog
        open={saveNameDialogOpen}
        defaultName={queryContext?.entityName ?? ''}
        hint={t('reports.savedReports.uniqueNameHint', {
          defaultValue: 'Название должно быть уникальным.',
        })}
        onSubmit={handleCreateSavedReport}
        onClose={() => setSaveNameDialogOpen(false)}
      />

      <DashboardReportNameDialog
        open={renameDialogOpen}
        defaultName={savedReportTitle}
        title={t('reports.savedReports.renameTitle', { defaultValue: 'Название отчёта' })}
        hint={t('reports.savedReports.uniqueNameHint', {
          defaultValue: 'Название должно быть уникальным.',
        })}
        onSubmit={async (name) => {
          const reportId = reportGenerationStore.getState().queryContext?.savedReportId;
          if (reportId == null) return 'Не удалось переименовать отчёт';
          const trimmed = name.trim();
          if (!trimmed) return 'Введите название отчёта';
          try {
            const renamed = await renameSavedReportPersist(reportId, trimmed);
            if (renamed.id !== reportId) {
              retargetSavedReportLocally(
                reportId,
                renamed.id,
                { title: trimmed },
                renamed.allotmentIdMap,
              );
              savedReportBaselineIdRef.current = renamed.id;
            }
            const ctx = reportGenerationStore.getState().queryContext;
            if (ctx?.savedReportId === reportId || ctx?.savedReportId === renamed.id) {
              reportGenerationStore.getState().setQueryContext({
                ...ctx,
                savedReportId: renamed.id,
                savedReportName: trimmed,
              });
            }
            return null;
          } catch (error) {
            if (isDuplicateReportNameError(error)) {
              return `Отчёт с названием «${trimmed}» уже существует. Укажите другое название или выберите его из сохранённых.`;
            }
            return error instanceof Error && error.message
              ? error.message
              : t('reports.loadError');
          }
        }}
        onClose={() => setRenameDialogOpen(false)}
      />

      <ReportBranchSwitchDialog
        open={branchSwitchDialogOpen && workspaceTab === 'reports'}
        branchName={pendingBranchSwitch?.name ?? ''}
        onConfirm={handleBranchSwitchConfirm}
        onCancel={handleBranchSwitchCancel}
      />
    </>
  );
}
