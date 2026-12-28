import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enqueueSnackbar } from 'notistack';

import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PersonAddAlt1Icon from '@mui/icons-material/PersonAddAlt1';
import {
  Autocomplete,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from '@mui/material';

import { UsersApi } from '@shared/api/baseQuerys';
import { appStore } from '@shared/model/app_store/AppStore';
import { Button, ButtonsType } from '@shared/ui/button';
import type { IUser } from '@shared/types/BaseQueryTypes';

import {
  fetchReportAccesses,
  grantReportAccess,
  revokeReportAccess,
} from '../dashboard/api/reportAccessesApi';
import type {
  DashboardAccessEntry,
  DashboardAccessLevel,
  ReportDashboardAllotmentReport,
} from '../dashboard/types';
import { isReportAnonymousUser } from '../lib/reportAnonymousUser';

import styles from './ReportsSavedReportAccessDialog.module.scss';

const LEVELS: DashboardAccessLevel[] = ['view', 'edit'];
const USER_PAGE_SIZE = 20;

type UserOption = { id: number; label: string };

type Props = {
  open: boolean;
  report: ReportDashboardAllotmentReport | null;
  onClose: () => void;
};

function finiteBranchId(value: unknown): number | undefined {
  if (value == null || value === '') return undefined;
  const branchId = Number(value);
  return Number.isFinite(branchId) ? branchId : undefined;
}

function reportAccessBranchId(report: ReportDashboardAllotmentReport | null): number | undefined {
  return (
    finiteBranchId(report?.branch?.id) ??
    finiteBranchId(appStore.getState().selectedBranchState?.id)
  );
}

function ownerLabelOf(report: ReportDashboardAllotmentReport | null): string {
  const author = report?.author;
  const ownerUserId = author?.id ?? 0;
  return (
    author?.fullName ||
    [author?.surname, author?.firstName, author?.middleName].filter(Boolean).join(' ').trim() ||
    author?.login ||
    (ownerUserId ? `ID ${ownerUserId}` : '')
  );
}

/** 409 «Пользователи не найдены: [id,…]» → ФИО из локального списка прав. */
function formatReportAccessErrorMessage(raw: string, rows: DashboardAccessEntry[]): string {
  const match = raw.match(/Пользователи не найдены:\s*\[([^\]]+)\]/i);
  if (!match) return raw;
  const labelsById = new Map(rows.map((row) => [row.userId, row.userLabel]));
  const labels = match[1]
    .split(',')
    .map((part) => {
      const id = Number(part.trim());
      if (!Number.isFinite(id)) return part.trim();
      const label = (labelsById.get(id) ?? '').trim();
      return label || `ID ${id}`;
    })
    .filter(Boolean);
  if (!labels.length) return raw;
  return `Пользователи не найдены: [${labels.join(', ')}]`;
}

export function ReportsSavedReportAccessDialog({ open, report, onClose }: Props) {
  const { t } = useTranslation();

  const levelLabel = (level: DashboardAccessLevel): string => {
    if (level === 'view') return t('reports.dashboard.accessView', { defaultValue: 'Просмотр' });
    return t('reports.dashboard.accessEdit', { defaultValue: 'Редактирование' });
  };

  const [baseline, setBaseline] = useState<DashboardAccessEntry[]>([]);
  const [rows, setRows] = useState<DashboardAccessEntry[]>([]);
  const [userOptions, setUserOptions] = useState<UserOption[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserOption | null>(null);
  const [selectedLevel, setSelectedLevel] = useState<DashboardAccessLevel>('view');
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [accessLoaded, setAccessLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ownerName, setOwnerName] = useState('');

  const reportRef = useRef(report);
  reportRef.current = report;
  const reportId = report?.id;
  const ownerUserId = report?.author?.id ?? 0;
  const ownerLabelFromDto = ownerLabelOf(report);

  useEffect(() => {
    setOwnerName('');
    const needsLookup = !ownerLabelFromDto.trim() || /^ID\s*\d+$/i.test(ownerLabelFromDto.trim());
    if (!open || !needsLookup || !Number.isFinite(ownerUserId) || ownerUserId <= 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await UsersApi.getUser(ownerUserId);
        if (cancelled || res.isError || res.data == null) return;
        const user = res.data as Partial<IUser>;
        const name =
          (user.fullName ?? '').trim() ||
          [user.surname, user.firstName, user.middleName].filter(Boolean).join(' ').trim();
        if (name) setOwnerName(name);
      } catch {
        // остаётся ownerLabel из DTO
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, ownerUserId, ownerLabelFromDto]);

  useEffect(() => {
    if (!open || reportId == null) return;
    let cancelled = false;
    setLoadingAccess(true);
    setAccessLoaded(false);
    setRows([]);
    setBaseline([]);
    setSelectedUser(null);
    setSelectedLevel('view');
    setInputValue('');
    setSearchQuery('');
    void fetchReportAccesses(reportId)
      .then((access) => {
        if (cancelled) return;
        const withoutOwner = access.filter((entry) => entry.userId !== ownerUserId);
        setBaseline(withoutOwner.map((entry) => ({ ...entry })));
        setRows(withoutOwner.map((entry) => ({ ...entry })));
        setAccessLoaded(true);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        enqueueSnackbar(
          error instanceof Error
            ? error.message
            : t('reports.savedReports.accessLoadFailed', {
                defaultValue: 'Не удалось загрузить права доступа',
              }),
          { variant: 'error' },
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingAccess(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, reportId, ownerUserId, t]);

  const isDirty = useMemo(() => {
    if (rows.length !== baseline.length) return true;
    const key = (entry: DashboardAccessEntry) => `${entry.userId}:${entry.level}`;
    const a = [...baseline].map(key).sort();
    const b = [...rows].map(key).sort();
    return a.some((value, index) => value !== b[index]);
  }, [baseline, rows]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setSearchQuery(inputValue.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open, inputValue]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingUsers(true);
    void (async () => {
      try {
        const branchId = reportAccessBranchId(reportRef.current);
        const res = await UsersApi.getList(
          {
            page: 0,
            limit: USER_PAGE_SIZE,
            searchQuery,
            filterOptions: branchId != null ? { branchId } : undefined,
            query: '&all.isActive.in=true&all.id.notIn=2',
          },
          false,
        );
        if (cancelled) return;
        if (res.isError || res.data == null) {
          setUserOptions([]);
          return;
        }
        const payload = res.data as { content?: IUser[] } | IUser[];
        const content = Array.isArray(payload) ? payload : (payload.content ?? []);
        setUserOptions(
          content
            .filter((user) => !isReportAnonymousUser(user))
            .map((user) => {
              const id = Number(user.id);
              if (!Number.isFinite(id) || id <= 0) return null;
              const label =
                (user.fullName ?? '').trim() ||
                [user.surname, user.firstName, user.middleName].filter(Boolean).join(' ').trim() ||
                user.email ||
                `ID ${id}`;
              return { id, label };
            })
            .filter((row): row is UserOption => row != null)
            .slice(0, USER_PAGE_SIZE),
        );
      } catch {
        if (!cancelled) setUserOptions([]);
      } finally {
        if (!cancelled) setLoadingUsers(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, searchQuery, reportId]);

  const occupiedIds = useMemo(() => {
    const set = new Set(rows.map((row) => row.userId));
    if (ownerUserId > 0) set.add(ownerUserId);
    return set;
  }, [rows, ownerUserId]);

  const availableUsers = useMemo(() => {
    const list = userOptions.filter((user) => !occupiedIds.has(user.id));
    if (selectedUser && !list.some((user) => user.id === selectedUser.id)) {
      return [selectedUser, ...list];
    }
    return list;
  }, [userOptions, occupiedIds, selectedUser]);

  const clearUserField = useCallback(() => {
    setSelectedUser(null);
    setInputValue('');
    setSearchQuery('');
  }, []);

  const handleAdd = useCallback(() => {
    if (!selectedUser) return;
    setRows((prev) => [
      ...prev,
      { userId: selectedUser.id, userLabel: selectedUser.label, level: selectedLevel },
    ]);
    clearUserField();
  }, [selectedUser, selectedLevel, clearUserField]);

  const handleRemoveRow = useCallback((userId: number) => {
    setRows((prev) => prev.filter((item) => item.userId !== userId));
  }, []);

  const handleSave = useCallback(async () => {
    if (!report) return;
    setSaving(true);
    try {
      const branchId = reportAccessBranchId(report);
      const nextByUser = new Map(rows.map((entry) => [entry.userId, entry]));
      const revokeIds = baseline
        .filter((entry) => !nextByUser.has(entry.userId))
        .map((entry) => entry.userId);
      const previousByUser = new Map(baseline.map((entry) => [entry.userId, entry]));
      const grants = rows
        .filter((entry) => previousByUser.get(entry.userId)?.level !== entry.level)
        .map((entry) => ({ userId: entry.userId, level: entry.level }));

      await revokeReportAccess(report.id, revokeIds, branchId);
      await grantReportAccess(report.id, grants, branchId);
      onClose();
    } catch (error) {
      const raw = error instanceof Error ? error.message : '';
      enqueueSnackbar(
        formatReportAccessErrorMessage(raw, rows) ||
          t('reports.savedReports.accessSaveFailed', {
            defaultValue: 'Не удалось сохранить права доступа',
          }),
        { variant: 'error' },
      );
    } finally {
      setSaving(false);
    }
  }, [report, rows, baseline, onClose, t]);

  if (!report) return null;

  const reportName = report.name?.trim() || String(report.id);

  return (
    <Dialog
      open={open}
      onClose={(_event, reason) => {
        if (reason === 'backdropClick') return;
        onClose();
      }}
      fullWidth
      maxWidth="sm">
      <DialogTitle>
        {t('reports.savedReports.accessTitle', { defaultValue: 'Доступ к отчёту' })}: {reportName}
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ mb: 1.5 }}>
          {t('reports.dashboard.accessOwner', {
            defaultValue: 'Владелец: {{name}}',
            name: ownerName || ownerLabelFromDto,
          }).replace('{{name}}', ownerName || ownerLabelFromDto)}
        </Typography>

        <div className={styles.accessList}>
          {loadingAccess ? (
            <CircularProgress size={20} />
          ) : rows.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('reports.dashboard.accessEmpty', {
                defaultValue: 'Нет пользователей с добавленными правами',
              })}
            </Typography>
          ) : (
            rows.map((row) => (
              <div key={row.userId} className={styles.accessRow}>
                <Typography variant="body2">
                  {row.userLabel}: {levelLabel(row.level)}
                </Typography>
                <IconButton
                  size="small"
                  disabled={saving}
                  aria-label={t('reports.dashboard.accessRevoke', { defaultValue: 'Отозвать' })}
                  onClick={() => handleRemoveRow(row.userId)}>
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </div>
            ))
          )}
        </div>

        <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>
          {t('reports.dashboard.accessAdd', { defaultValue: 'Добавить пользователя' })}
        </Typography>
        <div className={styles.accessAddRow}>
          <Autocomplete
            size="small"
            fullWidth
            options={availableUsers}
            loading={loadingUsers}
            value={selectedUser}
            inputValue={inputValue}
            filterOptions={(options) => options}
            getOptionLabel={(option) => option.label}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            onChange={(_, value) => {
              setSelectedUser(value);
              if (!value) {
                setInputValue('');
                setSearchQuery('');
              }
            }}
            onInputChange={(_, value, reason) => {
              if (reason === 'reset') return;
              setInputValue(value);
              if (reason === 'clear') {
                setSelectedUser(null);
                setSearchQuery('');
              }
            }}
            clearOnBlur={false}
            clearText={t('datePicker.clear', { defaultValue: 'Очистить' })}
            noOptionsText={
              loadingUsers
                ? t('common.loading', { defaultValue: 'Загрузка…' })
                : t('reports.dashboard.accessNoUsers', {
                    defaultValue: 'Нет доступных пользователей',
                  })
            }
            renderInput={(params) => (
              <TextField
                {...params}
                label={t('reports.dashboard.accessUser', { defaultValue: 'Пользователь' })}
                placeholder={t('reports.dashboard.accessUserSearch', {
                  defaultValue: 'Начните вводить ФИО',
                })}
                InputProps={{
                  ...params.InputProps,
                  endAdornment: (
                    <>
                      {loadingUsers ? <CircularProgress color="inherit" size={16} /> : null}
                      {params.InputProps.endAdornment}
                    </>
                  ),
                }}
              />
            )}
          />
          <FormControl size="small" sx={{ minWidth: 140 }} fullWidth>
            <InputLabel id="saved-report-add-level-label">
              {t('reports.dashboard.accessLevel', { defaultValue: 'Уровень' })}
            </InputLabel>
            <Select
              labelId="saved-report-add-level-label"
              label={t('reports.dashboard.accessLevel', { defaultValue: 'Уровень' })}
              value={selectedLevel}
              onChange={(event) => setSelectedLevel(event.target.value as DashboardAccessLevel)}>
              {LEVELS.map((level) => (
                <MenuItem key={level} value={level}>
                  {levelLabel(level)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Button
            typeButton={ButtonsType.action}
            startIcon={<PersonAddAlt1Icon />}
            disabled={!selectedUser || loadingAccess || !accessLoaded}
            onClick={handleAdd}>
            {t('common.add', { defaultValue: 'Добавить' })}
          </Button>
        </div>
      </DialogContent>
      <DialogActions>
        <Button
          typeButton={ButtonsType.action}
          disabled={!isDirty || saving || loadingAccess || !accessLoaded}
          isLoading={saving}
          onClick={() => void handleSave()}>
          {t('common.save', { defaultValue: 'Сохранить' })}
        </Button>
        <Button typeButton={ButtonsType.action} onClick={onClose}>
          {t('common.cancel', { defaultValue: 'Отмена' })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
