import { useTranslation } from 'react-i18next';

import { Box, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';

import {
  REPORT_COORDINATE_INPUT_MAX_LENGTH,
  finalizeReportCoordinateInput,
  formatReportCoordinateInput,
  isAcceptableReportCoordinateFilterValue,
  isValidReportCoordinateBetweenRange,
  isValidReportCoordinateInput,
  resolveReportCoordinateAxis,
  type ReportCoordinateAxis,
} from '@pages/reports/lib/formatReportCoordinateInput';
import { isReportBetweenFilterOperation } from '@pages/reports/lib/mapReportQueryOperator';
import type { Values } from '@shared/ui/search_multiple_select';

import { ReportTimeTextField } from './ReportTimeTextField';

import pageStyles from './Reports.module.scss';

type ReportCoordinateFilterFieldProps = {
  label: string;
  value: Values;
  onChange: (values: Values) => void;
  /** fieldName для оси latitude/longitude (диапазон и маска целой части). */
  fieldName?: string;
  operationCode?: string | null;
  operationNumberParameter?: number | null;
  sx?: SxProps<Theme>;
  overflowTooltip?: boolean;
};

function slotRaw(values: Values, index: number): string {
  const raw = values[index]?.value;
  return raw == null || raw === '' ? '' : String(raw);
}

export function ReportCoordinateFilterField({
  label,
  value,
  onChange,
  fieldName = '',
  operationCode,
  operationNumberParameter = null,
  sx,
  overflowTooltip = false,
}: ReportCoordinateFilterFieldProps) {
  const { t } = useTranslation();
  const axis: ReportCoordinateAxis = resolveReportCoordinateAxis(fieldName);
  const isRange = isReportBetweenFilterOperation(operationCode, operationNumberParameter);

  const commitSlot = (index: 0 | 1, nextRaw: string) => {
    const entry = nextRaw ? { value: nextRaw, label: nextRaw } : undefined;
    const slot0 = index === 0 ? entry : value[0];
    const slot1 = index === 1 ? entry : value[1];
    const next: Values = [];
    if (slot0) next[0] = slot0;
    if (slot1) next[1] = slot1;
    onChange(next);
  };

  const finalizeSlot = (index: 0 | 1) => {
    const raw = slotRaw(value, index);
    if (!raw.trim()) {
      commitSlot(index, '');
      return;
    }
    const finalized = finalizeReportCoordinateInput(raw, axis);
    commitSlot(index, finalized);
  };

  const slotInvalid = (raw: string, index: 0 | 1): boolean => {
    if (!raw.trim()) return false;
    if (!isValidReportCoordinateInput(raw, axis)) return true;
    if (!isAcceptableReportCoordinateFilterValue(raw, axis)) return true;
    if (!isRange) return false;
    const start = slotRaw(value, 0);
    const end = slotRaw(value, 1);
    if (!start.trim() || !end.trim()) return false;
    // Подсветка обоих слотов, если порядок неверный.
    return !isValidReportCoordinateBetweenRange(start, end, axis) && index <= 1;
  };

  if (isRange) {
    const startStr = slotRaw(value, 0);
    const endStr = slotRaw(value, 1);
    return (
      <Box className={pageStyles.reportFilterDateTimeRootRange}>
        <ReportTimeTextField
          label={t('reports.dateRangeStart')}
          value={startStr}
          placeholder={t('reports.coordinatePlaceholder')}
          invalid={slotInvalid(startStr, 0)}
          errorMessage={t('reports.coordinateFormatError')}
          maxLength={REPORT_COORDINATE_INPUT_MAX_LENGTH}
          inputMode="decimal"
          sx={sx}
          overflowTooltip={overflowTooltip}
          onChange={(raw) => commitSlot(0, formatReportCoordinateInput(raw, axis))}
          onBlur={() => finalizeSlot(0)}
        />
        <Typography
          component="span"
          className={pageStyles.reportFilterDateTimeRangeSep}
          color="text.secondary">
          —
        </Typography>
        <ReportTimeTextField
          label={t('reports.dateRangeEnd')}
          value={endStr}
          placeholder={t('reports.coordinatePlaceholder')}
          invalid={slotInvalid(endStr, 1)}
          errorMessage={t('reports.coordinateFormatError')}
          maxLength={REPORT_COORDINATE_INPUT_MAX_LENGTH}
          inputMode="decimal"
          sx={sx}
          overflowTooltip={overflowTooltip}
          onChange={(raw) => commitSlot(1, formatReportCoordinateInput(raw, axis))}
          onBlur={() => finalizeSlot(1)}
        />
      </Box>
    );
  }

  const coordinateValue = slotRaw(value, 0);
  const invalid =
    coordinateValue.length > 0 &&
    (!isValidReportCoordinateInput(coordinateValue, axis) ||
      !isAcceptableReportCoordinateFilterValue(coordinateValue, axis));

  return (
    <ReportTimeTextField
      label={label}
      value={coordinateValue}
      placeholder={t('reports.coordinatePlaceholder')}
      invalid={invalid}
      errorMessage={t('reports.coordinateFormatError')}
      maxLength={REPORT_COORDINATE_INPUT_MAX_LENGTH}
      inputMode="decimal"
      sx={sx}
      overflowTooltip={overflowTooltip}
      onChange={(raw) => {
        const formatted = formatReportCoordinateInput(raw, axis);
        onChange(formatted ? [{ value: formatted, label: formatted }] : []);
      }}
      onBlur={() => {
        if (!coordinateValue.trim()) {
          onChange([]);
          return;
        }
        const finalized = finalizeReportCoordinateInput(coordinateValue, axis);
        onChange(finalized ? [{ value: finalized, label: finalized }] : []);
      }}
    />
  );
}
