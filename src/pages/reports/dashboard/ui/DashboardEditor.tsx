import { useCallback, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { enqueueSnackbar } from 'notistack';

import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import SecurityIcon from '@mui/icons-material/Security';
import { FormControl, InputLabel, MenuItem, Select, TextField, Typography } from '@mui/material';

import { Button, ButtonsType } from '@shared/ui/button';

import { reportGenerationStore } from '../../model/reportGenerationStore';
import { reportsStore } from '../../model/reportsStore';
import { normalizeReportViewMode } from '../../types/reportApiTypes';
import { canFitDashboardWidgets, resizeDashboardLayout } from '../lib/dashboardLayout';
import {
  isDefaultDashboardColumnWidths,
  isDefaultDashboardRowHeights,
  normalizeDashboardColumnWidths,
  normalizeDashboardRowHeights,
} from '../lib/dashboardGridSize';
import {
  clearTextSelectionOnDoubleClick,
  preventMultiClickTextSelection,
  reportToolbarSelectNoTextSelectSx,
} from '../../lib/preventReportSelectTextSelect';
import { dashboardStore } from '../model/dashboardStore';
import type { DashboardLayoutPreset, DashboardWidgetBinding, ReportDashboard } from '../types';
import { DashboardAccessDialog } from './DashboardAccessDialog';
import { DashboardCellMergeControls } from './DashboardCellMergeControls';
import { DashboardGridResizeHandles } from './DashboardGridResizeHandles';
import { DashboardGridSizeControls } from './DashboardGridSizeControls';
import { DashboardReportNameDialog } from './DashboardReportNameDialog';
import { DashboardSavedReportsDialog } from './DashboardSavedReportsDialog';
import { DashboardWidgetCard } from './DashboardWidgetCard';

import styles from './Dashboard.module.scss';

type Props = {
  dashboard: ReportDashboard;
  onBack: () => void;
};

export function DashboardEditor({ dashboard, onBack }: Props) {
  const { t } = useTranslation();
  const updateDashboardMeta = dashboardStore((s) => s.updateDashboardMeta);
  const updateDashboardLayout = dashboardStore((s) => s.updateDashboardLayout);
  const updateDashboardGridSize = dashboardStore((s) => s.updateDashboardGridSize);
  const updateDashboardCellMerges = dashboardStore((s) => s.updateDashboardCellMerges);
  const removeCellWidget = dashboardStore((s) => s.removeCellWidget);
  const linkReportToDashboard = dashboardStore((s) => s.linkReportToDashboard);
  const saveReportAndLink = dashboardStore((s) => s.saveReportAndLink);
  const currentAccessLevel = dashboardStore((s) => s.currentAccessLevel);
  const storeError = dashboardStore((s) => s.error);
  const currentSavedReportId = reportGenerationStore((s) => s.queryContext?.savedReportId);
  const [accessOpen, setAccessOpen] = useState(false);
  const [savedReportsOpen, setSavedReportsOpen] = useState(false);
  const [pendingWidget, setPendingWidget] = useState<DashboardWidgetBinding | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [name, setName] = useState(dashboard.name);
  const [description, setDescription] = useState(dashboard.description);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [mergeRow, setMergeRow] = useState(0);
  const [mergeCol, setMergeCol] = useState(0);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [draftTracks, setDraftTracks] = useState<{
    columnWidths?: number[];
    rowHeights?: number[];
  } | null>(null);

  const level = currentAccessLevel(dashboard);
  const canEdit = level === 'owner' || level === 'edit';
  const canManageAccess = level === 'owner';
  const addedReportIds = useMemo(
    () =>
      dashboard.layout.cells
        .map((cell) => cell.widget?.reportId)
        .filter((reportId): reportId is number => reportId != null),
    [dashboard.layout.cells],
  );
  const currentReportAlreadyBound =
    currentSavedReportId != null && addedReportIds.includes(currentSavedReportId);

  const customColumnWidths = !isDefaultDashboardColumnWidths(
    dashboard.layout.cols,
    dashboard.layout.columnWidths,
  );
  const customRowHeights = !isDefaultDashboardRowHeights(
    dashboard.layout.rows,
    dashboard.layout.rowHeights,
  );
  const gridStyle = useMemo(() => {
    const columnWidths = normalizeDashboardColumnWidths(
      dashboard.layout.cols,
      draftTracks?.columnWidths ?? dashboard.layout.columnWidths,
    );
    const rowHeights = normalizeDashboardRowHeights(
      dashboard.layout.rows,
      draftTracks?.rowHeights ?? dashboard.layout.rowHeights,
    );
    const columnsCustom = draftTracks?.columnWidths != null || customColumnWidths;
    const rowsCustom = draftTracks?.rowHeights != null || customRowHeights;
    return {
      // Пока ширину не меняли — прежние равные столбцы.
      gridTemplateColumns: columnsCustom
        ? columnWidths.map((weight) => `minmax(96px, ${weight}fr)`).join(' ')
        : `repeat(${dashboard.layout.cols}, minmax(0, 1fr))`,
      // Пока высоту не меняли — строки растут от 180px, как раньше.
      // После изменения строки делят высоту сетки: одна растёт — соседняя сужается.
      gridTemplateRows: draftTracks?.rowHeights
        ? draftTracks.rowHeights.map((height) => `${Math.round(height)}px`).join(' ')
        : rowsCustom
          ? rowHeights.map((height) => `minmax(96px, ${height}fr)`).join(' ')
          : `repeat(${dashboard.layout.rows}, minmax(180px, auto))`,
    };
  }, [
    customColumnWidths,
    customRowHeights,
    dashboard.layout.cols,
    dashboard.layout.columnWidths,
    dashboard.layout.rowHeights,
    dashboard.layout.rows,
    draftTracks,
  ]);

  const persistMeta = useCallback(async () => {
    if (!canEdit) return;
    await updateDashboardMeta(dashboard.id, { name, description });
  }, [canEdit, dashboard.id, name, description, updateDashboardMeta]);

  const rejectLayoutIfCannotFit = useCallback(
    (rows: number, cols: number): boolean => {
      if (canFitDashboardWidgets(dashboard.layout, rows, cols)) {
        setLinkError(null);
        return false;
      }
      setLinkError(
        t('reports.dashboard.layoutTooSmall', {
          defaultValue:
            'Нельзя уменьшить сетку: число отчётов больше, чем ячеек в новой раскладке',
        }),
      );
      return true;
    },
    [dashboard.layout, t],
  );

  const handlePresetChange = useCallback(
    async (preset: DashboardLayoutPreset) => {
      if (!canEdit) return;
      if (preset === 'fixed_2x2') {
        if (rejectLayoutIfCannotFit(2, 2)) return;
        await updateDashboardLayout(
          dashboard.id,
          resizeDashboardLayout(dashboard.layout, 2, 2, 'fixed_2x2'),
        );
        return;
      }
      await updateDashboardLayout(
        dashboard.id,
        resizeDashboardLayout(
          dashboard.layout,
          dashboard.layout.rows,
          dashboard.layout.cols,
          'custom',
        ),
      );
    },
    [canEdit, dashboard, rejectLayoutIfCannotFit, updateDashboardLayout],
  );

  const handleResize = useCallback(
    async (rows: number, cols: number) => {
      if (!canEdit) return;
      if (rejectLayoutIfCannotFit(rows, cols)) return;
      await updateDashboardLayout(
        dashboard.id,
        resizeDashboardLayout(dashboard.layout, rows, cols, 'custom'),
      );
    },
    [canEdit, dashboard, rejectLayoutIfCannotFit, updateDashboardLayout],
  );

  /**
   * «Привязать текущий отчёт» — только отчёт со вкладки «Отчёты» (не поиск в сохранённых).
   * Несохранённый: диалог имени → save + link.
   * Уже сохранённый (ctx.savedReportId, на будущее): только link.
   */
  const bindCurrentReport = useCallback(async () => {
    if (!canEdit) return;
    const ctx = reportGenerationStore.getState().queryContext;
    if (!ctx) return;
    if (
      ctx.savedReportId != null &&
      dashboard.layout.cells.some((cell) => cell.widget?.reportId === ctx.savedReportId)
    ) {
      return;
    }
    setLinkError(null);

    // На будущее: вкладка «Отчёты» открыла уже сохранённый отчёт.
    if (ctx.savedReportId != null) {
      const message = await linkReportToDashboard(dashboard.id, ctx.savedReportId);
      if (message) enqueueSnackbar(message, { variant: 'error' });
      return;
    }

    const viewMode = normalizeReportViewMode(reportsStore.getState().viewMode);
    const chartSpec = reportsStore.getState().chartSpec;
    setPendingWidget({
      title: `${ctx.entityName}`,
      entityName: ctx.entityName,
      body: ctx.body,
      branchIds: ctx.branchIds,
      columnHeaderLabels: ctx.columnHeaderLabels,
      branchOffices: ctx.branchOffices,
      preferredViewMode: viewMode,
      chartSpec: viewMode === 'chart' ? (ctx.chartSpec ?? chartSpec) : undefined,
    });
  }, [canEdit, dashboard.id, dashboard.layout.cells, linkReportToDashboard]);

  return (
    <div className={styles.editorRoot}>
      <div
        className={styles.editorToolbar}
        onMouseDown={preventMultiClickTextSelection}
        onDoubleClick={clearTextSelectionOnDoubleClick}
        style={{ userSelect: 'none' }}>
        <Button typeButton={ButtonsType.action} startIcon={<ArrowBackIcon />} onClick={onBack}>
          {t('reports.dashboard.backToList', { defaultValue: 'К списку' })}
        </Button>
        <Button
          typeButton={ButtonsType.action}
          startIcon={settingsOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
          onClick={() => setSettingsOpen((open) => !open)}>
          {settingsOpen
            ? t('reports.dashboard.hideSettings', { defaultValue: 'Скрыть панель' })
            : t('reports.dashboard.showSettings', { defaultValue: 'Развернуть панель' })}
        </Button>
        {settingsOpen ? (
          <>
            <TextField
              size="small"
              label={t('reports.dashboard.name', { defaultValue: 'Название' })}
              value={name}
              disabled={!canEdit}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => void persistMeta()}
              sx={{ minWidth: 220 }}
            />
            <TextField
              size="small"
              label={t('reports.dashboard.description', { defaultValue: 'Описание' })}
              value={description}
              disabled={!canEdit}
              onChange={(event) => setDescription(event.target.value)}
              onBlur={() => void persistMeta()}
              sx={{ minWidth: 260, flex: 1 }}
            />
            <FormControl
              size="small"
              sx={{ minWidth: 160, ...reportToolbarSelectNoTextSelectSx }}
              disabled={!canEdit}
              onDoubleClick={clearTextSelectionOnDoubleClick}>
              <InputLabel id="dashboard-layout-preset">
                {t('reports.dashboard.layoutPreset', { defaultValue: 'Разметка' })}
              </InputLabel>
              <Select
                labelId="dashboard-layout-preset"
                label={t('reports.dashboard.layoutPreset', { defaultValue: 'Разметка' })}
                value={dashboard.layout.preset}
                onChange={(event) =>
                  void handlePresetChange(event.target.value as DashboardLayoutPreset)
                }>
                <MenuItem value="fixed_2x2">
                  {t('reports.dashboard.layoutFixed22', { defaultValue: 'Фиксированная 2×2' })}
                </MenuItem>
                <MenuItem value="custom">
                  {t('reports.dashboard.layoutCustom', { defaultValue: 'Своя сетка' })}
                </MenuItem>
              </Select>
            </FormControl>
            {dashboard.layout.preset === 'custom' ? (
              <>
                <FormControl size="small" sx={{ minWidth: 100 }} disabled={!canEdit}>
                  <InputLabel id="dashboard-rows-label">
                    {t('reports.dashboard.rows', { defaultValue: 'Строки' })}
                  </InputLabel>
                  <Select
                    labelId="dashboard-rows-label"
                    label={t('reports.dashboard.rows', { defaultValue: 'Строки' })}
                    value={dashboard.layout.rows}
                    onChange={(event) =>
                      void handleResize(Number(event.target.value), dashboard.layout.cols)
                    }>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <MenuItem key={n} value={n}>
                        {n}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 100 }} disabled={!canEdit}>
                  <InputLabel id="dashboard-cols-label">
                    {t('reports.dashboard.cols', { defaultValue: 'Столбцы' })}
                  </InputLabel>
                  <Select
                    labelId="dashboard-cols-label"
                    label={t('reports.dashboard.cols', { defaultValue: 'Столбцы' })}
                    value={dashboard.layout.cols}
                    onChange={(event) =>
                      void handleResize(dashboard.layout.rows, Number(event.target.value))
                    }>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <MenuItem key={n} value={n}>
                        {n}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </>
            ) : null}
            {canManageAccess ? (
              <Button
                typeButton={ButtonsType.action}
                startIcon={<SecurityIcon />}
                onClick={() => setAccessOpen(true)}>
                {t('reports.dashboard.accessButton', { defaultValue: 'Права доступа' })}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>

      {settingsOpen ? (
        <Typography variant="body2" color="text.secondary">
          {t(
            'reports.dashboard.editorHint',
            'Сформируйте отчёт во вкладке «Отчёты», затем привяжите его к ячейке сетки.',
          )}
        </Typography>
      ) : null}
      {settingsOpen && canEdit ? (
        <DashboardGridSizeControls
          layout={dashboard.layout}
          disabled={!canEdit}
          onCommit={(size) => {
            setDraftTracks(null);
            void updateDashboardGridSize(dashboard.id, size);
          }}
        />
      ) : null}
      {settingsOpen && canEdit ? (
        <DashboardCellMergeControls
          layout={dashboard.layout}
          row={mergeRow}
          col={mergeCol}
          disabled={!canEdit}
          onSelect={(row, col) => {
            const origin = dashboard.layout.cells.find(
              (cell) => cell.row === row && cell.col === col && !cell.covered,
            );
            const merge = dashboard.layout.cellMerges?.find(
              (item) =>
                row >= item.row &&
                row < item.row + item.rowSpan &&
                col >= item.col &&
                col < item.col + item.colSpan,
            );
            setMergeRow(origin?.row ?? merge?.row ?? 0);
            setMergeCol(origin?.col ?? merge?.col ?? 0);
            setLinkError(null);
          }}
          onLayout={(layout) => {
            setLinkError(null);
            void updateDashboardCellMerges(dashboard.id, layout);
          }}
          onReject={(message) => setLinkError(message)}
        />
      ) : null}
      {/* Ошибки прав доступа показываем snackbar’ом в диалоге — не дублируем под тулбаром. */}
      {!accessOpen && (storeError || linkError) ? (
        <Typography variant="body2" color="error">
          {linkError || storeError}
        </Typography>
      ) : null}

      <div
        className={[
          styles.gridWrap,
          customRowHeights && !draftTracks?.rowHeights ? styles.gridWrapFill : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          draftTracks?.rowHeights
            ? { height: gridRef.current?.offsetHeight }
            : undefined
        }>
      <div
        ref={gridRef}
        className={[
          styles.grid,
          customColumnWidths || draftTracks?.columnWidths ? styles.gridCustomCols : '',
          customRowHeights || draftTracks?.rowHeights ? styles.gridCustomRows : '',
          dashboard.layout.cellMerges?.length ? styles.gridMerged : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={gridStyle}>
        {dashboard.layout.cells
          .filter((cell) => !cell.covered)
          .map((cell) => {
            const rowSpan = cell.rowSpan && cell.rowSpan > 1 ? cell.rowSpan : 1;
            const colSpan = cell.colSpan && cell.colSpan > 1 ? cell.colSpan : 1;
            const merged = Boolean(dashboard.layout.cellMerges?.length);
            const selected =
              settingsOpen && canEdit && cell.row === mergeRow && cell.col === mergeCol;
            const style: CSSProperties | undefined = merged
              ? {
                  gridColumn: `${cell.col + 1} / span ${colSpan}`,
                  gridRow: `${cell.row + 1} / span ${rowSpan}`,
                }
              : undefined;
            return (
              <DashboardWidgetCard
                key={cell.id}
                cell={cell}
                canEdit={canEdit}
                currentReportAlreadyBound={currentReportAlreadyBound}
                style={style}
                className={selected ? styles.cellSelected : undefined}
                onBindCurrentReport={() => void bindCurrentReport()}
                onPickSavedReport={() => {
                  setLinkError(null);
                  setSavedReportsOpen(true);
                }}
                onClear={() => void removeCellWidget(dashboard.id, cell.id)}
              />
            );
          })}
      </div>
      {canEdit ? (
        <DashboardGridResizeHandles
          gridRef={gridRef}
          cols={dashboard.layout.cols}
          rows={dashboard.layout.rows}
          disabled={!canEdit}
          onPreview={(axis, size) =>
            setDraftTracks((current) => ({
              columnWidths: axis === 'col' ? size.columnWidths : current?.columnWidths,
              rowHeights: axis === 'row' ? size.rowHeights : current?.rowHeights,
            }))
          }
          onCommit={(axis, size) => {
            setDraftTracks(null);
            void updateDashboardGridSize(dashboard.id, {
              columnWidths:
                axis === 'col'
                  ? size.columnWidths
                  : (dashboard.layout.columnWidths ??
                    Array.from({ length: dashboard.layout.cols }, () => 1)),
              rowHeights:
                axis === 'row'
                  ? size.rowHeights
                  : (dashboard.layout.rowHeights ??
                    Array.from({ length: dashboard.layout.rows }, () => 180)),
            });
          }}
        />
      ) : null}
      </div>

      <DashboardAccessDialog
        open={accessOpen}
        dashboard={dashboard}
        onClose={() => setAccessOpen(false)}
      />
      <DashboardReportNameDialog
        open={pendingWidget != null}
        defaultName={pendingWidget?.entityName ?? ''}
        onSubmit={(reportName) =>
          pendingWidget
            ? saveReportAndLink(dashboard.id, pendingWidget, reportName)
            : Promise.resolve(null)
        }
        onClose={() => setPendingWidget(null)}
      />
      <DashboardSavedReportsDialog
        open={savedReportsOpen}
        addedReportIds={addedReportIds}
        onSelect={(reportId) => linkReportToDashboard(dashboard.id, reportId)}
        onClose={() => setSavedReportsOpen(false)}
      />
    </div>
  );
}
