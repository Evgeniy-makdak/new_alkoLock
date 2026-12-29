import { useTranslation } from 'react-i18next';

import { Button, ButtonsType } from '@shared/ui/button';

import {
  DEFAULT_DASHBOARD_COLUMN_WEIGHT,
  DEFAULT_DASHBOARD_ROW_HEIGHT,
} from '../lib/dashboardGridSize';
import type { DashboardLayout } from '../types';

import styles from './Dashboard.module.scss';

type Props = {
  layout: DashboardLayout;
  disabled: boolean;
  onCommit: (size: { columnWidths: number[]; rowHeights: number[] }) => void;
};

/** Сброс ширины столбцов и высоты строк текущего дашборда. Сами размеры меняются мышью на сетке. */
export function DashboardGridSizeControls({ layout, disabled, onCommit }: Props) {
  const { t } = useTranslation();

  return (
    <div className={styles.gridSizeBar}>
      <Button
        typeButton={ButtonsType.action}
        disabled={disabled}
        onClick={() =>
          onCommit({
            columnWidths: Array.from({ length: layout.cols }, () => DEFAULT_DASHBOARD_COLUMN_WEIGHT),
            rowHeights: Array.from({ length: layout.rows }, () => DEFAULT_DASHBOARD_ROW_HEIGHT),
          })
        }>
        {t('reports.dashboard.resetGridSize', { defaultValue: 'Сбросить размеры' })}
      </Button>
    </div>
  );
}
