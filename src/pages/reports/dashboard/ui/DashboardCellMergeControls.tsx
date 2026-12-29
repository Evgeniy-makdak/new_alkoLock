import { useTranslation } from 'react-i18next';

import { FormControl, InputLabel, MenuItem, Select, Typography } from '@mui/material';

import { Button, ButtonsType } from '@shared/ui/button';

import {
  findDashboardCellOrigin,
  mergeDashboardCellDown,
  mergeDashboardCellRight,
  unmergeDashboardCell,
} from '../lib/dashboardCellMerge';
import type { DashboardLayout } from '../types';

import styles from './Dashboard.module.scss';

type Props = {
  layout: DashboardLayout;
  row: number;
  col: number;
  disabled: boolean;
  onSelect: (row: number, col: number) => void;
  onLayout: (layout: DashboardLayout) => void;
  onReject: (message: string) => void;
};

/** Выбор ячейки и объединение с соседней справа или снизу. */
export function DashboardCellMergeControls({
  layout,
  row,
  col,
  disabled,
  onSelect,
  onLayout,
  onReject,
}: Props) {
  const { t } = useTranslation();
  const origin = findDashboardCellOrigin(layout, row, col);
  const selectedRow = origin?.row ?? 0;
  const selectedCol = origin?.col ?? 0;

  const apply = (next: DashboardLayout | null) => {
    if (!next) {
      onReject(
        t('reports.dashboard.mergeRejected', {
          defaultValue: 'Эту ячейку сейчас нельзя объединить или разъединить',
        }),
      );
      return;
    }
    onLayout(next);
  };

  return (
    <div className={styles.gridSizeBar}>
      <Typography variant="caption" color="text.secondary" className={styles.gridSizeLabel}>
        {t('reports.dashboard.mergeCells', { defaultValue: 'Объединение ячеек' })}
      </Typography>
      <FormControl size="small" sx={{ minWidth: 88 }} disabled={disabled}>
        <InputLabel id="dashboard-merge-row">
          {t('reports.dashboard.mergeRow', { defaultValue: 'Строка' })}
        </InputLabel>
        <Select
          labelId="dashboard-merge-row"
          label={t('reports.dashboard.mergeRow', { defaultValue: 'Строка' })}
          value={selectedRow + 1}
          onChange={(event) => onSelect(Number(event.target.value) - 1, selectedCol)}>
          {Array.from({ length: layout.rows }, (_, index) => (
            <MenuItem key={index} value={index + 1}>
              {index + 1}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <FormControl size="small" sx={{ minWidth: 96 }} disabled={disabled}>
        <InputLabel id="dashboard-merge-col">
          {t('reports.dashboard.mergeCol', { defaultValue: 'Столбец' })}
        </InputLabel>
        <Select
          labelId="dashboard-merge-col"
          label={t('reports.dashboard.mergeCol', { defaultValue: 'Столбец' })}
          value={selectedCol + 1}
          onChange={(event) => onSelect(selectedRow, Number(event.target.value) - 1)}>
          {Array.from({ length: layout.cols }, (_, index) => (
            <MenuItem key={index} value={index + 1}>
              {index + 1}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <Button
        typeButton={ButtonsType.action}
        disabled={disabled}
        onClick={() => apply(mergeDashboardCellRight(layout, selectedRow, selectedCol))}>
        {t('reports.dashboard.mergeRight', { defaultValue: 'Вправо' })}
      </Button>
      <Button
        typeButton={ButtonsType.action}
        disabled={disabled}
        onClick={() => apply(mergeDashboardCellDown(layout, selectedRow, selectedCol))}>
        {t('reports.dashboard.mergeDown', { defaultValue: 'Вниз' })}
      </Button>
      <Button
        typeButton={ButtonsType.action}
        disabled={disabled}
        onClick={() => apply(unmergeDashboardCell(layout, selectedRow, selectedCol))}>
        {t('reports.dashboard.unmerge', { defaultValue: 'Разъединить' })}
      </Button>
      <Typography variant="caption" color="text.secondary" className={styles.gridSizeHint}>
        {t('reports.dashboard.mergeHint', {
          defaultValue:
            'Выберите ячейку и объедините её с соседней справа или снизу. Повторное нажатие расширяет область.',
        })}
      </Typography>
    </div>
  );
}
