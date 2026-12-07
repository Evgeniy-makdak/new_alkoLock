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

import { isReportAnonymousUser } from '../../lib/reportAnonymousUser';
import { dashboardStore } from '../model/dashboardStore';
import type { DashboardAccessEntry, DashboardAccessLevel, ReportDashboard } from '../types';

import styles from './Dashboard.module.scss';

const LEVELS: DashboardAccessLevel[] = ['view', 'edit'];
/** Как в боковых селектах: первая порция из ответа бэка. */
const USER_PAGE_SIZE = 20;

type UserOption = { id: number; label: string };

/** 409 «Пользователи не найдены: [id,…]» → ФИО из локального списка прав. */
function formatDashboardAccessErrorMessage(
  raw: string,
  rows: DashboardAccessEntry[],
): string {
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

type Props = {
  open: boolean;
  dashboard: ReportDashboard | null;
  onClose: () => void;
};

export function DashboardAccessDialog({ open, dashboard, onClose }: Props) {
  const { t } = useTranslation();
  // Как в compose отчётов: суперадмин = authId 1 (appStore / auth).
  const authId = appStore((s) => s.authId);
  const isSuperAdmin = Number(authId) === 1;

  const levelLabel = (level: DashboardAccessLevel): string => {
    if (level === 'view') return t('reports.dashboard.accessView', { defaultValue: 'Просмотр' });
    return t('reports.dashboard.accessEdit', { defaultValue: 'Редактирование' });
  };

  const setAccessList = dashboardStore((s) => s.setAccessList);
  const [rows, setRows] = useState<DashboardAccessEntry[]>([]);
  const [userOptions, setUserOptions] = useState<UserOption[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserOption | null>(null);
  const [selectedLevel, setSelectedLevel] = useState<DashboardAccessLevel>('view');
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ownerName, setOwnerName] = useState('');

  // DTO дашборда может отдавать автора без ФИО (ownerLabel → «ID 1») — берём fullName у пользователя.
  const ownerUserId = dashboard?.ownerUserId ?? 0;
  const ownerLabelFromDto = dashboard?.ownerLabel ?? '';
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

  // Список прав инициализируем при открытии/смене дашборда; обновление дашборда после отзыва права
  // не должно сбрасывать ещё не сохранённые добавления.
  const dashboardRef = useRef(dashboard);
  dashboardRef.current = dashboard;
  const dashboardId = dashboard?.id;
  useEffect(() => {
    const current = dashboardRef.current;
    if (!open || !current) return;
    setRows(current.access.map((entry) => ({ ...entry })));
    setSelectedUser(null);
    setSelectedLevel('view');
    setInputValue('');
    setSearchQuery('');
    // Не оставляем чужую ошибку store под диалогом (редактор тоже читает store.error).
    dashboardStore.setState({ error: null });
  }, [open, dashboardId]);

  /** «Сохранить» активна только после изменений в списке прав. */
  const isDirty = useMemo(() => {
    const baseline = dashboard?.access ?? [];
    if (rows.length !== baseline.length) return true;
    const key = (entry: DashboardAccessEntry) => `${entry.userId}:${entry.level}`;
    const a = [...baseline].map(key).sort();
    const b = [...rows].map(key).sort();
    return a.some((value, index) => value !== b[index]);
  }, [dashboard?.access, rows]);

  // Debounce подстроки поиска → запрос к бэку.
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
        // Обычный админ: только пользователи филиала дашборда (иначе PUT 409).
        // Суперадмин (authId=1): без branch-фильтра — пользователи всех филиалов.
        const branchId = dashboardRef.current?.branchId;
        const res = await UsersApi.getList(
          {
            page: 0,
            limit: USER_PAGE_SIZE,
            searchQuery: searchQuery,
            filterOptions:
              !isSuperAdmin && branchId != null ? { branchId } : undefined,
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
  }, [open, searchQuery, dashboardId, isSuperAdmin]);

  const occupiedIds = useMemo(() => {
    const set = new Set(rows.map((row) => row.userId));
    if (dashboard) set.add(dashboard.ownerUserId);
    return set;
  }, [rows, dashboard]);

  const availableUsers = useMemo(() => {
    const list = userOptions.filter((user) => !occupiedIds.has(user.id));
    // Выбранный пользователь остаётся в options, иначе Autocomplete сбрасывает label.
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

  // Удаление только локально (как добавление): на бэк уходит при «Сохранить», «Отмена» откатывает.
  const handleRemoveRow = useCallback((userId: number) => {
    setRows((prev) => prev.filter((item) => item.userId !== userId));
  }, []);

  const handleSave = useCallback(async () => {
    if (!dashboard) return;
    setSaving(true);
    try {
      const saved = await setAccessList(dashboard.id, rows);
      if (saved) {
        onClose();
        return;
      }
      // Одна красная плашка (snackbar), ФИО вместо id; store.error чистим — иначе дубль в редакторе.
      const raw = dashboardStore.getState().error ?? '';
      dashboardStore.setState({ error: null });
      enqueueSnackbar(
        formatDashboardAccessErrorMessage(raw, rows) ||
          t('reports.dashboard.accessSaveFailed', {
            defaultValue: 'Не удалось сохранить права доступа',
          }),
        { variant: 'error' },
      );
    } finally {
      setSaving(false);
    }
  }, [dashboard, rows, setAccessList, onClose, t]);

  if (!dashboard) return null;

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
        {t('reports.dashboard.accessTitle', { defaultValue: 'Доступ к дашборду' })}:{' '}
        {dashboard.name}
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ mb: 1.5 }}>
          {t('reports.dashboard.accessOwner', {
            defaultValue: 'Владелец: {{name}}',
            name: ownerName || dashboard.ownerLabel,
          }).replace('{{name}}', ownerName || dashboard.ownerLabel)}
        </Typography>

        <div className={styles.accessList}>
          {rows.length === 0 ? (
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
            <InputLabel id="dashboard-add-level-label">
              {t('reports.dashboard.accessLevel', { defaultValue: 'Уровень' })}
            </InputLabel>
            <Select
              labelId="dashboard-add-level-label"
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
            disabled={!selectedUser}
            onClick={handleAdd}>
            {t('common.add', { defaultValue: 'Добавить' })}
          </Button>
        </div>
      </DialogContent>
      <DialogActions>
        <Button
          typeButton={ButtonsType.action}
          disabled={!isDirty || saving}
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
