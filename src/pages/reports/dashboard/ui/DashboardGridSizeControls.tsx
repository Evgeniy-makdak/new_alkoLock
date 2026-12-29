import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { TextField, Typography } from '@mui/material';

import { Button, ButtonsType } from '@shared/ui/button';

import {
  DEFAULT_DASHBOARD_COLUMN_WEIGHT,
  DEFAULT_DASHBOARD_ROW_HEIGHT,
  MAX_DASHBOARD_COLUMN_WEIGHT,
  MAX_DASHBOARD_ROW_HEIGHT,
  MIN_DASHBOARD_COLUMN_WEIGHT,
  MIN_DASHBOARD_ROW_HEIGHT,
  normalizeDashboardColumnWidths,
  normalizeDashboardRowHeights,
} from '../lib/dashboardGridSize';
import type { DashboardLayout } from '../types';

import styles from './Dashboard.module.scss';

type Props = {
  layout: DashboardLayout;
  disabled: boolean;
  onCommit: (size: { columnWidths: number[]; rowHeights: number[] }) => void;
};

function widthsOf(layout: DashboardLayout): number[] {
  return normalizeDashboardColumnWidths(layout.cols, layout.columnWidths);
}

function heightsOf(layout: DashboardLayout): number[] {
  return normalizeDashboardRowHeights(layout.rows, layout.rowHeights);
}

/** Компактные поля ширины столбцов и высоты строк текущего дашборда. */
export function DashboardGridSizeControls({ layout, disabled, onCommit }: Props) {
  const { t } = useTranslation();
  const [columnWidths, setColumnWidths] = useState(() => widthsOf(layout));
  const [rowHeights, setRowHeights] = useState(() => heightsOf(layout));

  useEffect(() => {
    setColumnWidths(widthsOf(layout));
    setRowHeights(heightsOf(layout));
  }, [layout.cols, layout.rows, layout.columnWidths, layout.rowHeights]);

  const commit = (nextWidths: number[], nextHeights: number[]) => {
    onCommit({
      columnWidths: normalizeDashboardColumnWidths(layout.cols, nextWidths),
      rowHeights: normalizeDashboardRowHeights(layout.rows, nextHeights),
    });
  };

  return (
    <div className={styles.gridSizeBar}>
      <Typography variant="caption" color="text.secondary" className={styles.gridSizeLabel}>
        {t('reports.dashboard.columnWidths', { defaultValue: 'Ширина столбцов' })}
      </Typography>
      {columnWidths.map((width, index) => (
        <TextField
          key={`col-${index}`}
          size="small"
          type="number"
          label={t('reports.dashboard.columnShort', 'Ст. {{n}}').replace(
            '{{n}}',
            String(index + 1),
          )}
          value={width}
          disabled={disabled}
          inputProps={{
            min: MIN_DASHBOARD_COLUMN_WEIGHT,
            max: MAX_DASHBOARD_COLUMN_WEIGHT,
            step: 1,
            'aria-label': t('reports.dashboard.columnWidth', 'Ширина столбца {{n}}').replace(
              '{{n}}',
              String(index + 1),
            ),
          }}
          onChange={(event) => {
            const next = columnWidths.slice();
            next[index] = Number(event.target.value);
            setColumnWidths(next);
          }}
          onBlur={(event) => {
            const next = columnWidths.slice();
            next[index] = Number(event.target.value);
            setColumnWidths(next);
            commit(next, rowHeights);
          }}
          sx={{ width: 72 }}
        />
      ))}
      <Typography variant="caption" color="text.secondary" className={styles.gridSizeLabel}>
        {t('reports.dashboard.rowHeights', { defaultValue: 'Высота строк' })}
      </Typography>
      {rowHeights.map((height, index) => (
        <TextField
          key={`row-${index}`}
          size="small"
          type="number"
          label={t('reports.dashboard.rowShort', 'Стр. {{n}}').replace('{{n}}', String(index + 1))}
          value={height}
          disabled={disabled}
          inputProps={{
            min: MIN_DASHBOARD_ROW_HEIGHT,
            max: MAX_DASHBOARD_ROW_HEIGHT,
            step: 10,
            'aria-label': t('reports.dashboard.rowHeight', 'Высота строки {{n}}').replace(
              '{{n}}',
              String(index + 1),
            ),
          }}
          onChange={(event) => {
            const next = rowHeights.slice();
            next[index] = Number(event.target.value);
            setRowHeights(next);
          }}
          onBlur={(event) => {
            const next = rowHeights.slice();
            next[index] = Number(event.target.value);
            setRowHeights(next);
            commit(columnWidths, next);
          }}
          sx={{ width: 76 }}
        />
      ))}
      <Button
        typeButton={ButtonsType.action}
        disabled={disabled}
        onClick={() => {
          const nextWidths = Array.from(
            { length: layout.cols },
            () => DEFAULT_DASHBOARD_COLUMN_WEIGHT,
          );
          const nextHeights = Array.from({ length: layout.rows }, () => DEFAULT_DASHBOARD_ROW_HEIGHT);
          setColumnWidths(nextWidths);
          setRowHeights(nextHeights);
          commit(nextWidths, nextHeights);
        }}>
        {t('reports.dashboard.resetGridSize', { defaultValue: 'Сбросить размеры' })}
      </Button>
      <Typography variant="caption" color="text.secondary" className={styles.gridSizeHint}>
        {t('reports.dashboard.gridSizeHint', {
          defaultValue:
            'У столбца число — доля ширины: 1 как обычно, 2 вдвое шире. У строки — высота в пикселях.',
        })}
      </Typography>
    </div>
  );
}
