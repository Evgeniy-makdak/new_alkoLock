import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enqueueSnackbar } from 'notistack';

import ClearIcon from '@mui/icons-material/Clear';
import {
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  List,
  ListItemButton,
  ListItemText,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';

import { InputSearchDelay } from '@shared/config/permissionsEnums';
import { useDebounce } from '@shared/hooks/useDebounce';
import { Button, ButtonsType } from '@shared/ui/button';

import { fetchSavedReports } from '../api/savedReportsApi';
import { resolveReportEntityName } from '../lib/mapAllotmentToWidget';
import type { ReportDashboardAllotmentReport } from '../types';

type Props = {
  open: boolean;
  addedReportIds?: number[];
  /** @returns текст ошибки или null, если отчёт привязан. */
  onSelect: (reportId: number) => Promise<string | null>;
  onClose: () => void;
};

/** Выбор уже сохранённого отчёта для привязки к дашборду (без создания копии). */
export function DashboardSavedReportsDialog({
  open,
  addedReportIds = [],
  onSelect,
  onClose,
}: Props) {
  const addedReportIdSet = useMemo(() => new Set(addedReportIds), [addedReportIds]);
  const { t } = useTranslation();
  const [reports, setReports] = useState<ReportDashboardAllotmentReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery] = useDebounce(query, InputSearchDelay);
  // Пустой ввод сразу снимает фильтр; набор строки уходит на бэк после паузы.
  const nameContains = query.trim() === '' ? '' : debouncedQuery;

  if (!open && query !== '') {
    setQuery('');
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setLoading(true);
    fetchSavedReports(nameContains ? { nameContains } : undefined)
      .then((list) => {
        if (!cancelled) setReports(list);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setReports([]);
          setError(e instanceof Error ? e.message : 'Failed to load reports');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, nameContains]);

  const filtered = useMemo(() => {
    // ASC по наименованию — только отображение в этой модалке.
    return [...reports].sort((a, b) => {
      const nameA = (a.name || resolveReportEntityName(a) || '').trim();
      const nameB = (b.name || resolveReportEntityName(b) || '').trim();
      return nameA.localeCompare(nameB, 'ru', { sensitivity: 'base' });
    });
  }, [reports]);

  const handleSelect = async (reportId: number) => {
    if (addedReportIdSet.has(reportId)) return;
    setBusyId(reportId);
    setError(null);
    try {
      const message = await onSelect(reportId);
      if (message) {
        // Ошибка привязки (в т.ч. дубль) — snackbar; диалог выбора не закрываем.
        enqueueSnackbar(message, { variant: 'error' });
      } else {
        onClose();
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={(_event, reason) => {
        if (busyId != null || reason === 'backdropClick') return;
        onClose();
      }}
      fullWidth
      maxWidth="sm">
      <DialogTitle>
        {t('reports.dashboard.savedReportsTitle', { defaultValue: 'Сохранённые отчёты' })}
      </DialogTitle>
      <DialogContent dividers>
        <TextField
          fullWidth
          size="small"
          sx={{ mb: 1.5, mt: 0.5 }}
          label={t('reports.dashboard.savedReportsSearch', { defaultValue: 'Поиск' })}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          InputProps={{
            endAdornment: query ? (
              <InputAdornment position="end">
                <Tooltip title={t('map.clear')}>
                  <IconButton
                    edge="end"
                    size="small"
                    onClick={() => setQuery('')}
                    aria-label={t('map.clear')}>
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </InputAdornment>
            ) : undefined,
          }}
        />
        {error ? (
          <Typography variant="body2" color="error" sx={{ mb: 1 }}>
            {error}
          </Typography>
        ) : null}
        {loading ? (
          <CircularProgress size={24} />
        ) : filtered.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('reports.dashboard.savedReportsEmpty', {
              defaultValue: 'Нет сохранённых отчётов',
            })}
          </Typography>
        ) : (
          <List dense disablePadding sx={{ maxHeight: 360, overflow: 'auto' }}>
            {filtered.map((report) => {
              const alreadyAdded = addedReportIdSet.has(report.id);
              return (
                <ListItemButton
                  key={report.id}
                  disabled={busyId != null || alreadyAdded}
                  onClick={() => void handleSelect(report.id)}
                  sx={{ position: 'relative', alignItems: 'flex-start', pr: alreadyAdded ? 1 : 2 }}>
                  <ListItemText
                    primary={report.name || resolveReportEntityName(report)}
                    secondary={resolveReportEntityName(report)}
                    sx={alreadyAdded ? { pb: 1.5 } : undefined}
                  />
                  {alreadyAdded ? (
                    <Typography
                      sx={{
                        position: 'absolute',
                        right: 8,
                        bottom: 4,
                        fontSize: 10,
                        lineHeight: 1.2,
                        color: 'text.secondary',
                      }}>
                      {t('reports.dashboard.reportAlreadyAdded', {
                        defaultValue: 'Отчет уже добавлен',
                      })}
                    </Typography>
                  ) : null}
                </ListItemButton>
              );
            })}
          </List>
        )}
      </DialogContent>
      <DialogActions>
        <Button typeButton={ButtonsType.action} disabled={busyId != null} onClick={onClose}>
          {t('common.cancel', { defaultValue: 'Отмена' })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
