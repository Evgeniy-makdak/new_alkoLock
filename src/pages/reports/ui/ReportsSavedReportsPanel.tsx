import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enqueueSnackbar } from 'notistack';

import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import { Tooltip } from '@mui/material';
import type { Dayjs } from 'dayjs';
import { GridActionsCellItem, type GridColDef } from '@mui/x-data-grid';

import { TableRowControls } from '@entities/table_row_controls/ui/TableRowControls';
import { Table } from '@shared/components/Table/Table';
import { TableHeaderWrapper } from '@shared/components/table_header_wrapper/ui/TableHeaderWrapper';
import { InputSearchDelay } from '@shared/config/permissionsEnums';
import { useDebounce } from '@shared/hooks/useDebounce';
import { appStore } from '@shared/model/app_store/AppStore';
import { InputsDates } from '@shared/ui/inputs_dates/InputsDates';
import { SearchInput } from '@shared/ui/search_input/SearchInput';
import { Formatters } from '@shared/utils/formatters';

import {
  deleteSavedReport,
  fetchSavedReports,
  isDuplicateReportNameError,
} from '../dashboard/api/savedReportsApi';
import { retargetSavedReportLocally } from '../dashboard/model/dashboardStore';
import { renameSavedReportPersist } from '../lib/replaceSavedReport';
import type { ReportDashboardAllotmentReport } from '../dashboard/types';
import { DashboardReportNameDialog } from '../dashboard/ui/DashboardReportNameDialog';
import { reportGenerationStore } from '../model/reportGenerationStore';

import { ReportsSavedReportAccessDialog } from './ReportsSavedReportAccessDialog';
import { ReportsSavedReportDeleteDialog } from './ReportsSavedReportDeleteDialog';

type SavedReportRow = {
  id: number;
  name: string;
};

type Props = {
  onOpen: (reportId: number) => Promise<void>;
};

export function ReportsSavedReportsPanel({ onOpen }: Props) {
  const { t } = useTranslation();
  const selectedBranchId = appStore((s) => s.selectedBranchState?.id);
  const [reports, setReports] = useState<ReportDashboardAllotmentReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [reportToDelete, setReportToDelete] = useState<SavedReportRow | null>(null);
  const [accessReport, setAccessReport] = useState<ReportDashboardAllotmentReport | null>(null);
  const [reportToRename, setReportToRename] = useState<SavedReportRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState<Dayjs | null>(null);
  const [endDate, setEndDate] = useState<Dayjs | null>(null);
  const startDateIso = Formatters.formatToISODate(startDate);
  const endDateIso = Formatters.formatToISODate(endDate);
  const [debouncedSearchQuery] = useDebounce(searchQuery, InputSearchDelay);

  const runReportAction = useCallback(
    (reportId: number, action: (id: number) => Promise<void>) => {
      if (openingId != null) return;
      setOpeningId(reportId);
      void action(reportId)
        .catch((error: unknown) => {
          enqueueSnackbar(error instanceof Error ? error.message : t('reports.loadError'), {
            variant: 'error',
          });
        })
        .finally(() => setOpeningId(null));
    },
    [openingId, t],
  );

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchSavedReports({
        startDate: startDateIso || undefined,
        endDate: endDateIso || undefined,
        nameContains: debouncedSearchQuery,
      });
      setReports(list);
    } catch (error) {
      setReports([]);
      enqueueSnackbar(error instanceof Error ? error.message : t('reports.loadError'), {
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [debouncedSearchQuery, endDateIso, startDateIso, t]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchSavedReports({
      startDate: startDateIso || undefined,
      endDate: endDateIso || undefined,
      nameContains: debouncedSearchQuery,
    })
      .then((list) => {
        if (!cancelled) setReports(list);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setReports([]);
        enqueueSnackbar(error instanceof Error ? error.message : t('reports.loadError'), {
          variant: 'error',
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearchQuery, endDateIso, selectedBranchId, startDateIso, t]);

  const rows = useMemo<SavedReportRow[]>(
    () =>
      reports.map((report) => ({
        id: report.id,
        name: report.name?.trim() || String(report.id),
      })),
    [reports],
  );

  const columns = useMemo<GridColDef[]>(
    () => [
      {
        field: 'name',
        headerName: t('reports.savedReports.name', { defaultValue: 'Название' }),
        flex: 1,
        minWidth: 180,
      },
      {
        field: 'actions',
        type: 'actions',
        headerName: t('tables.actions', { defaultValue: 'Действия' }),
        sortable: false,
        filterable: false,
        disableClickEventBubbling: true,
        width: 220,
        renderCell: ({ row }: { row: SavedReportRow }) => (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Tooltip title={t('reports.savedReports.rename', { defaultValue: 'Переименовать' })}>
              <span>
                <GridActionsCellItem
                  label="rename"
                  icon={<DriveFileRenameOutlineIcon />}
                  onClick={() => setReportToRename(row)}
                />
              </span>
            </Tooltip>
            <TableRowControls
              permissions={['SYSTEM_GLOBAL_ADMIN']}
              showEdit={false}
              autoWidth
              outlineDeleteIcon
              onClickDelete={() => setReportToDelete(row)}
            />
            <Tooltip title={t('reports.savedReports.access', { defaultValue: 'Доступы' })}>
              <span>
                <GridActionsCellItem
                  label="access"
                  icon={<SecurityOutlinedIcon />}
                  onClick={() => {
                    const report = reports.find((item) => item.id === row.id);
                    if (report) setAccessReport(report);
                  }}
                />
              </span>
            </Tooltip>
          </div>
        ),
      },
    ],
    [reports, runReportAction, t],
  );

  const handleDelete = async () => {
    if (!reportToDelete) return;
    setDeleting(true);
    try {
      await deleteSavedReport(reportToDelete.id);
      setReportToDelete(null);
      await loadReports();
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : t('reports.loadError'), {
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
      }}>
      <TableHeaderWrapper>
        <SearchInput
          value={searchQuery}
          setState={setSearchQuery}
          onClear={() => setSearchQuery('')}
          showStatusFilter={false}
        />
        <InputsDates
          valueStartDatePicker={startDate}
          valueEndDatePicker={endDate}
          onChangeStartDate={(date) => setStartDate(date)}
          onChangeEndDate={(date) => setEndDate(date)}
          onClear={() => {
            setStartDate(null);
            setEndDate(null);
          }}
        />
      </TableHeaderWrapper>
      <div style={{ flex: 1, minHeight: 0 }}>
        <Table
          columns={columns}
          rows={rows}
          loading={loading || openingId != null}
          paginationMode="client"
          pageNumber={0}
          pointer
          disableRowSelectionOnClick
          hideFooterSelectedRowCount
          onRowClick={(params) => {
            if (reportToDelete || reportToRename || accessReport || openingId != null) return;
            const reportId = Number(params.row?.id);
            if (!Number.isFinite(reportId)) return;
            runReportAction(reportId, onOpen);
          }}
        />
      </div>
      <ReportsSavedReportAccessDialog
        open={accessReport != null}
        report={accessReport}
        onClose={() => setAccessReport(null)}
      />
      <DashboardReportNameDialog
        open={reportToRename != null}
        defaultName={reportToRename?.name ?? ''}
        title={t('reports.savedReports.renameTitle', { defaultValue: 'Название отчёта' })}
        hint={t('reports.savedReports.uniqueNameHint', {
          defaultValue: 'Название должно быть уникальным.',
        })}
        onSubmit={async (name) => {
          if (!reportToRename) return 'Не удалось переименовать отчёт';
          const trimmed = name.trim();
          if (!trimmed) return 'Введите название отчёта';
          try {
            const renamed = await renameSavedReportPersist(reportToRename.id, trimmed);
            if (renamed.id !== reportToRename.id) {
              retargetSavedReportLocally(
                reportToRename.id,
                renamed.id,
                { title: trimmed },
                renamed.allotmentIdMap,
              );
            }
            const ctx = reportGenerationStore.getState().queryContext;
            if (ctx?.savedReportId === reportToRename.id || ctx?.savedReportId === renamed.id) {
              reportGenerationStore.getState().setQueryContext({
                ...ctx,
                savedReportId: renamed.id,
                savedReportName: trimmed,
              });
            }
            await loadReports();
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
        onClose={() => setReportToRename(null)}
      />
      <ReportsSavedReportDeleteDialog
        open={!!reportToDelete}
        reportName={reportToDelete?.name ?? ''}
        deleting={deleting}
        onClose={() => {
          if (deleting) return;
          setReportToDelete(null);
        }}
        onConfirm={() => {
          void handleDelete();
        }}
      />
    </div>
  );
}
