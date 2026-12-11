import { useLayoutEffect, useRef, type ReactNode, type KeyboardEvent } from 'react';

import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import { IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';

import {
  backspaceReportTimeAtCaret,
  deleteReportTimeAtCaret,
  getReportTimeSegmentSelection,
  replaceReportTimeDigitAtCaret,
  resolveReportTimeSegmentAtCaret,
  stepReportTime,
  stepReportTimeAtSegment,
} from '@pages/reports/lib/formatReportTimeInput';
import { OverflowTooltip } from '@shared/ui/overflow_tooltip/OverflowTooltip';

type ReportTimeTextFieldProps = {
  label: ReactNode;
  value: string;
  placeholder?: string;
  invalid: boolean;
  errorMessage: string;
  onChange: (value: string) => void;
  /** Опционально: blur (координаты — finalize/padding). Не влияет на time stepArrows. */
  onBlur?: () => void;
  className?: string;
  sx?: SxProps<Theme>;
  maxLength?: number;
  inputMode?: 'numeric' | 'decimal' | 'text';
  /** Tooltip с полным label/placeholder при обрезке текста в узком поле. */
  overflowTooltip?: boolean;
  /**
   * Стрелки ↑/↓ (и клавиши) + сегментный UX ЧЧ:ММ (каретка/Backspace без сдвига).
   * Только для datetime-фильтра отчётов — не включать для координат.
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
  onBlur,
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
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);

  useLayoutEffect(() => {
    if (!stepArrows) return;
    const pending = pendingSelectionRef.current;
    const input = inputRef.current;
    if (!pending || !input) return;
    input.setSelectionRange(pending.start, pending.end);
    pendingSelectionRef.current = null;
  }, [value, stepArrows]);

  const applyMinuteStep = (deltaMinutes: number) => {
    onChange(stepReportTime(value, deltaMinutes));
  };

  const commitSegmentEdit = (
    nextValue: string,
    selection: { start: number; end: number },
  ) => {
    pendingSelectionRef.current = selection;
    onChange(nextValue);
  };

  const handleSegmentKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const input = inputRef.current;
    if (!input) return;

    const caret = input.selectionStart ?? 0;
    const selectionEnd = input.selectionEnd ?? caret;

    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const segment = resolveReportTimeSegmentAtCaret(caret);
      const delta = event.key === 'ArrowUp' ? 1 : -1;
      commitSegmentEdit(
        stepReportTimeAtSegment(value, segment, delta),
        getReportTimeSegmentSelection(segment),
      );
      return;
    }

    if (event.key === 'Backspace') {
      event.preventDefault();
      const next = backspaceReportTimeAtCaret(value, caret, selectionEnd);
      commitSegmentEdit(next.value, { start: next.caret, end: next.caret });
      return;
    }

    if (event.key === 'Delete') {
      event.preventDefault();
      const next = deleteReportTimeAtCaret(value, caret, selectionEnd);
      commitSegmentEdit(next.value, { start: next.caret, end: next.caret });
      return;
    }

    if (/^\d$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const writeCaret = selectionEnd > caret ? caret : caret;
      const next = replaceReportTimeDigitAtCaret(value, writeCaret, event.key);
      commitSegmentEdit(next.value, { start: next.caret, end: next.caret });
    }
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
        inputRef={stepArrows ? inputRef : undefined}
        InputLabelProps={{
          // При заполненном значении лейбл в notch не обрезаем («Время»).
          sx: {
            maxWidth: 'none',
            overflow: 'visible',
            whiteSpace: 'nowrap',
          },
        }}
        inputProps={{
          maxLength,
          inputMode,
          'aria-invalid': invalid,
          ...(stepArrows ? { spellCheck: false, autoComplete: 'off' } : {}),
        }}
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
                        onClick={() => applyMinuteStep(1)}
                        sx={{ padding: 0, width: 18, height: 16 }}>
                        <KeyboardArrowUpIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                      <IconButton
                        size="small"
                        tabIndex={-1}
                        aria-label="-"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => applyMinuteStep(-1)}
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
        onChange={(e) => {
          if (stepArrows) {
            // Сегментный ввод идёт через onKeyDown; onChange — запас для paste/IME.
            return;
          }
          onChange(e.target.value);
        }}
        onPaste={
          stepArrows
            ? (event) => {
                event.preventDefault();
                const text = event.clipboardData.getData('text') ?? '';
                const digits = text.replace(/\D/g, '').slice(0, 4);
                if (!digits) return;
                let nextValue = value;
                let caret = inputRef.current?.selectionStart ?? 0;
                for (const digit of digits) {
                  const next = replaceReportTimeDigitAtCaret(nextValue, caret, digit);
                  nextValue = next.value;
                  caret = next.caret;
                }
                commitSegmentEdit(nextValue, { start: caret, end: caret });
              }
            : undefined
        }
        onKeyDown={stepArrows ? handleSegmentKeyDown : undefined}
        onBlur={onBlur}
      />
    </Tooltip>
  );

  if (overflowTooltip && overflowTitle) {
    return <OverflowTooltip title={overflowTitle}>{field}</OverflowTooltip>;
  }

  return field;
}
