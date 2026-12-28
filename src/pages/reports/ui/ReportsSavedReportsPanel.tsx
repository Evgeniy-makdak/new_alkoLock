import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enqueueSnackbar } from 'notistack';

import type { GridColDef } from '@mui/x-data-grid';

import { TableRowControls } from '@entities/table_row_controls/ui/TableRowControls';
import { Table } from '@shared/components/Table/Table';
import { appStore } from '@shared/model/app_store/AppStore';
import { Formatters } from '@shared/utils/formatters';

import {
  deleteSavedReport,
  fetchSavedReports,
} from '../dashboard/api/savedReportsApi';
import type { ReportDashboardAllotmentReport } from '../dashboard/types';

import { ReportsSavedReportDeleteDialog } from './ReportsSavedReportDeleteDialog';

type SavedReportRow = {
  id: number;
  name: string;
  description: string;
  createdAt: string;
};

type Props = {
  onOpen: (reportId: number) => Promise<void>;
  onEdit: (reportId: number) => Promise<void>;
};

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

function resolveSavedReportDescription(report: ReportDashboardAllotmentReport): string {
  const direct = report.description?.trim();
  if (direct) return direct;
  const nested = parseSavedReportDefinition(report.definition)?.description;
  return typeof nested === 'string' ? nested.trim() : '';
}

export function ReportsSavedReportsPanel({ onOpen, onEdit }: Props) {
  const { t } = useTranslation();
  const selectedBranchId = appStore((s) => s.selectedBranchState?.id);
  const [reports, setReports] = useState<ReportDashboardAllotmentReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [reportToDelete, setReportToDelete] = useState<SavedReportRow | null>(null);
  const [deleting, setDeleting] = useState(false);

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
      const list = await fetchSavedReports();
      setReports(list);
    } catch (error) {
      setReports([]);
      enqueueSnackbar(error instanceof Error ? error.message : t('reports.loadError'), {
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadReports();
  }, [loadReports, selectedBranchId]);

  const rows = useMemo<SavedReportRow[]>(
    () =>
      reports.map((report) => ({
        id: report.id,
        name: report.name?.trim() || String(report.id),
        description: resolveSavedReportDescription(report),
        createdAt: report.createdAt ? Formatters.formatISODate(report.createdAt) : '-',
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
        field: 'description',
        headerName: t('reports.dashboard.description', { defaultValue: 'Описание' }),
        flex: 1.4,
        minWidth: 200,
      },
      {
        field: 'createdAt',
        headerName: t('tables.creationDate', { defaultValue: 'Дата создания' }),
        flex: 0.8,
        minWidth: 170,
      },
      {
        field: 'actions',
        type: 'actions',
        sortable: false,
        filterable: false,
        disableClickEventBubbling: true,
        width: 100,
        renderCell: ({ row }: { row: SavedReportRow }) => (
          <TableRowControls
            permissions={['SYSTEM_GLOBAL_ADMIN']}
            onClickEdit={() => runReportAction(row.id, onEdit)}
            onClickDelete={() => setReportToDelete(row)}
          />
        ),
      },
    ],
    [onEdit, runReportAction, t],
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
    <>
      <Table
        columns={columns}
        rows={rows}
        loading={loading || openingId != null}
        paginationMode="client"
        pointer
        disableRowSelectionOnClick
        hideFooterSelectedRowCount
        onRowClick={(params) => {
          if (reportToDelete || openingId != null) return;
          const reportId = Number(params.row?.id);
          if (!Number.isFinite(reportId)) return;
          runReportAction(reportId, onOpen);
        }}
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
    </>
  );
}
