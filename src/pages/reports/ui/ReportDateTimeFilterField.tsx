import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import dayjs, { type Dayjs } from 'dayjs';

import { Box, Button, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';

import {
  combineDateAndTimeToIso,
  formatDateTimeDisplay,
  isValidReportDateTimeBetweenRange,
  parseStoredDateTimeValue,
} from '@pages/reports/lib/formatReportDateTimeFilterValue';
import {
  formatReportTimeInput,
  isCompleteReportTime,
} from '@pages/reports/lib/formatReportTimeInput';
import { isReportBetweenFilterOperation } from '@pages/reports/lib/mapReportQueryOperator';
import {
  REPORT_ROLLING_DATE_PRESETS,
  resolveReportRollingDateRange,
  type ReportRollingDatePreset,
} from '@pages/reports/lib/reportRelativeDatePresets';
import { InputDate } from '@shared/ui/input_date/InputDate';
import type { Values } from '@shared/ui/search_multiple_select';

import { ReportTimeTextField } from './ReportTimeTextField';

import pageStyles from './Reports.module.scss';

const dateFieldSlotProps = {
  textField: {
    size: 'small' as const,
    fullWidth: false,
    sx: {
      width: 182,
      minWidth: 182,
      maxWidth: 182,
      '& .MuiOutlinedInput-root, & .MuiPickersOutlinedInput-root, & .MuiPickersInputBase-root': {
        width: 182,
        maxWidth: 182,
        minHeight: 40,
        boxSizing: 'border-box',
        overflow: 'hidden',
        pr: '10px',
      },
      '& .MuiInputLabel-root': {
        overflow: 'visible',
      },
      '& .MuiInputBase-input, & .MuiPickersInputBase-input': {
        minWidth: 0,
        width: 'auto',
        flex: '1 1 auto',
      },
      '& .MuiIconButton-root': {
        padding: '4px',
        marginRight: '2px',
        flexShrink: 0,
      },
    },
  },
  // В строке фильтров clear+calendar не влезают в 182px — clear отключаем.
  field: { clearable: false },
};

/** Шире 84px: лейбл «Время» + стрелки шага не режутся в notch. */
const timeFieldSx = {
  width: 128,
  minWidth: 128,
  maxWidth: 128,
  flex: '0 0 128px',
};

type ReportDateTimeFilterFieldProps = {
  value: Values;
  onChange: (values: Values) => void;
  operationCode?: string | null;
  operationNumberParameter?: number | null;
};

type DateTimePairProps = {
  dateLabel: string;
  storedRaw: unknown;
  onCommit: (iso: string | null) => void;
  /** Ошибка порядка between — красная обводка + helperText под полем (как в формах). */
  rangeInvalid?: boolean;
  rangeErrorMessage?: string;
  /** Календарь: не раньше / не позже связанной даты диапазона (день включительно). */
  minDate?: Dayjs | null;
  maxDate?: Dayjs | null;
};

function DateTimePair({
  dateLabel,
  storedRaw,
  onCommit,
  rangeInvalid = false,
  rangeErrorMessage = '',
  minDate = null,
  maxDate = null,
}: DateTimePairProps) {
  const { t } = useTranslation();
  const theme = useTheme();

  const storedKey = storedRaw == null || storedRaw === '' ? '' : String(storedRaw);

  const parsed = useMemo(
    () => (storedKey ? parseStoredDateTimeValue(storedRaw as string | number) : null),
    [storedKey, storedRaw],
  );

  const [datePart, setDatePart] = useState<Dayjs | null>(parsed?.date ?? null);
  // По умолчанию 00:00 (пустой фильтр / только дата).
  const [timePart, setTimePart] = useState(parsed?.time || '00:00');

  useEffect(() => {
    if (!storedKey) {
      setDatePart(null);
      setTimePart('00:00');
      return;
    }
    if (parsed) {
      setDatePart(parsed.date);
      setTimePart(parsed.time || '00:00');
    }
  }, [storedKey, parsed]);

  const commit = (date: Dayjs | null, time: string, fromTimeInput = false) => {
    // Дата не задана — фильтр очищается (штатное поведение поля даты).
    if (!date) {
      onCommit(null);
      return;
    }
    const effectiveTime = time.trim() ? time : '00:00';
    if (!isCompleteReportTime(effectiveTime)) {
      // Незавершённый ввод времени с клавиатуры: не трогаем уже сохранённое
      // значение фильтра, иначе сбрасывается выбранная ранее дата.
      if (fromTimeInput) {
        return;
      }
      onCommit(combineDateAndTimeToIso(date, '00:00'));
      return;
    }
    onCommit(combineDateAndTimeToIso(date, effectiveTime));
  };

  const timeInvalid = timePart.length > 0 && !isCompleteReportTime(timePart);

  const dateSlotProps = useMemo(
    () => ({
      ...dateFieldSlotProps,
      textField: {
        ...dateFieldSlotProps.textField,
        error: rangeInvalid || undefined,
        helperText: rangeInvalid && rangeErrorMessage ? rangeErrorMessage : undefined,
        FormHelperTextProps: {
          sx: {
            mx: 0,
            mt: 0.5,
            fontSize: '0.75rem',
            lineHeight: 1.25,
            whiteSpace: 'normal',
          },
        },
      },
    }),
    [rangeInvalid, rangeErrorMessage],
  );

  return (
    <Box className={pageStyles.reportFilterDateTimePairFields}>
      <Box className={pageStyles.reportFilterDateField}>
        <InputDate
          label={dateLabel}
          value={datePart}
          minDate={minDate ?? undefined}
          maxDate={maxDate ?? undefined}
          onChange={(next) => {
            const date = next ?? null;
            setDatePart(date);
            commit(date, timePart);
          }}
          slotProps={dateSlotProps}
          theme={theme}
        />
      </Box>
      <Box className={pageStyles.reportFilterTimeField}>
        <ReportTimeTextField
          label={t('reports.timeOfDayLabel')}
          value={timePart}
          placeholder={t('reports.timePlaceholder')}
          invalid={timeInvalid}
          errorMessage={t('reports.timeFormatError')}
          sx={timeFieldSx}
          stepArrows
          onChange={(raw) => {
            const formatted = formatReportTimeInput(raw);
            setTimePart(formatted);
            // Пустой ввод при наборе допускается; в payload — 00:00.
            // Незавершённый ввод не трогает сохранённое значение (иначе сбрасывается дата).
            commit(datePart, formatted, true);
          }}
        />
      </Box>
    </Box>
  );
}

export function ReportDateTimeFilterField({
  value,
  onChange,
  operationCode,
  operationNumberParameter = null,
}: ReportDateTimeFilterFieldProps) {
  const { t } = useTranslation();
  const isRange = isReportBetweenFilterOperation(operationCode, operationNumberParameter);

  const makeEntry = (isoValue: string) => ({
    value: isoValue,
    label: formatDateTimeDisplay(dayjs(isoValue)),
  });

  const commitAt = (index: number, iso: string | null) => {
    const slot0 = index === 0 ? (iso ? makeEntry(iso) : undefined) : value[0];
    const slot1 = index === 1 ? (iso ? makeEntry(iso) : undefined) : value[1];
    const next: Values = [];
    if (slot0) next[0] = slot0;
    if (slot1) next[1] = slot1;
    onChange(next);
  };

  const applyRollingPreset = (preset: ReportRollingDatePreset) => {
    const { from, to } = resolveReportRollingDateRange(preset);
    onChange([makeEntry(from), makeEntry(to)]);
  };

  if (isRange) {
    const startRaw = value[0]?.value;
    const endRaw = value[1]?.value;
    const bothFilled =
      startRaw != null &&
      startRaw !== '' &&
      endRaw != null &&
      endRaw !== '';
    const rangeInvalid =
      bothFilled && !isValidReportDateTimeBetweenRange(startRaw, endRaw);
    const rangeErrorMessage = rangeInvalid
      ? t('reports.dateRangeOrderError')
      : '';

    // День включительно: один календарный день ещё допустим (порядок решает время).
    const startDay = (() => {
      if (startRaw == null || startRaw === '') return null;
      const parsed = parseStoredDateTimeValue(startRaw as string | number);
      return parsed?.date?.isValid() ? parsed.date.startOf('day') : null;
    })();
    const endDay = (() => {
      if (endRaw == null || endRaw === '') return null;
      const parsed = parseStoredDateTimeValue(endRaw as string | number);
      return parsed?.date?.isValid() ? parsed.date.startOf('day') : null;
    })();

    return (
      <Box className={pageStyles.reportFilterDateTimeRootRange}>
        <Box
          className={pageStyles.reportFilterDateTimePresets}
          role="group"
          aria-label={t('reports.datePresetsAriaLabel')}>
          {REPORT_ROLLING_DATE_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              type="button"
              size="small"
              variant="outlined"
              className={pageStyles.reportFilterDateTimePresetBtn}
              onClick={() => applyRollingPreset(preset.id)}>
              {t(preset.labelKey)}
            </Button>
          ))}
        </Box>
        <DateTimePair
          dateLabel={t('reports.dateRangeStartDate')}
          storedRaw={startRaw}
          rangeInvalid={rangeInvalid}
          rangeErrorMessage={rangeErrorMessage}
          maxDate={endDay}
          onCommit={(iso) => commitAt(0, iso)}
        />
        <Typography
          component="span"
          className={pageStyles.reportFilterDateTimeRangeSep}
          color="text.secondary">
          —
        </Typography>
        <DateTimePair
          dateLabel={t('reports.dateRangeEndDate')}
          storedRaw={endRaw}
          rangeInvalid={rangeInvalid}
          rangeErrorMessage={rangeErrorMessage}
          minDate={startDay}
          onCommit={(iso) => commitAt(1, iso)}
        />
      </Box>
    );
  }

  return (
    <Box className={pageStyles.reportFilterDateTimeRoot}>
      <DateTimePair
        dateLabel={t('tables.date')}
        storedRaw={value[0]?.value}
        onCommit={(iso) =>
          onChange(iso ? [{ value: iso, label: formatDateTimeDisplay(dayjs(iso)) }] : [])
        }
      />
    </Box>
  );
}
