import type { ReactNode } from 'react';

import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import { IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';

import { stepReportTime } from '@pages/reports/lib/formatReportTimeInput';
import { OverflowTooltip } from '@shared/ui/overflow_tooltip/OverflowTooltip';

type ReportTimeTextFieldProps = {
  label: ReactNode;
  value: string;
  placeholder?: string;
  invalid: boolean;
  errorMessage: string;
  onChange: (value: string) => void;
  className?: string;
  sx?: SxProps<Theme>;
  maxLength?: number;
  inputMode?: 'numeric' | 'decimal' | 'text';
  /** Tooltip с полным label/placeholder при обрезке текста в узком поле. */
  overflowTooltip?: boolean;
  /**
   * Стрелки ↑/↓ (и клавиши) с шагом 1 мин и зацикливанием 00:00↔23:59.
   * Только для полей времени в фильтрах отчётов — не включать для координат.
   */
  stepArrows?: boolean;
};

/** Поле времени в строке фильтров: ошибка в tooltip, без helperText (не ломает flex-вёрстку). */
export function ReportTimeTextField({
  label,
  value,
  placeholder,
  invalid,
  errorMessage,
  onChange,
  className,
  sx,
  maxLength = 5,
  inputMode = 'numeric',
  overflowTooltip = false,
  stepArrows = false,
}: ReportTimeTextFieldProps) {
  const labelText = typeof label === 'string' ? label.trim() : '';
  const placeholderText = placeholder?.trim() ?? '';
  const overflowTitle = labelText || placeholderText;

  const applyStep = (deltaMinutes: number) => {
    onChange(stepReportTime(value, deltaMinutes));
  };

  const field = (
    <Tooltip
      open={invalid}
      title={errorMessage}
      placement="bottom-start"
      arrow
      disableHoverListener
      disableFocusListener
      disableTouchListener
      describeChild>
      <TextField
        className={className}
        label={label}
        value={value}
        placeholder={placeholder}
        error={invalid}
        size="small"
        InputLabelProps={{
          // При заполненном значении лейбл в notch не обрезаем («Время»).
          sx: {
            maxWidth: 'none',
            overflow: 'visible',
            whiteSpace: 'nowrap',
          },
        }}
        inputProps={{ maxLength, inputMode, 'aria-invalid': invalid }}
        InputProps={
          stepArrows
            ? {
                endAdornment: (
                  <InputAdornment position="end" sx={{ marginLeft: 0, marginRight: '-4px' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        flexDirection: 'column',
                        maxHeight: 36,
                        justifyContent: 'center',
                      }}>
                      <IconButton
                        size="small"
                        tabIndex={-1}
                        aria-label="+"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => applyStep(1)}
                        sx={{ padding: 0, width: 18, height: 16 }}>
                        <KeyboardArrowUpIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                      <IconButton
                        size="small"
                        tabIndex={-1}
                        aria-label="-"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => applyStep(-1)}
                        sx={{ padding: 0, width: 18, height: 16 }}>
                        <KeyboardArrowDownIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    </span>
                  </InputAdornment>
                ),
              }
            : undefined
        }
        sx={[
          {
            '& .MuiOutlinedInput-notchedOutline legend': {
              maxWidth: '100%',
            },
            '& .MuiInputLabel-root': {
              maxWidth: 'none',
              overflow: 'visible',
            },
          },
          ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
        ]}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={
          stepArrows
            ? (event) => {
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  applyStep(1);
                } else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  applyStep(-1);
                }
              }
            : undefined
        }
      />
    </Tooltip>
  );

  if (overflowTooltip && overflowTitle) {
    return <OverflowTooltip title={overflowTitle}>{field}</OverflowTooltip>;
  }

  return field;
}
