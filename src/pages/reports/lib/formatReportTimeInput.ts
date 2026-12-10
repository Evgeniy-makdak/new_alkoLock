/** Маска ввода времени 24ч (ЧЧ:ММ), как в TimeIntervalDialog. */
export function formatReportTimeInput(value: string): string {
  const numbers = value.replace(/\D/g, '');

  if (numbers.length === 0) return '';

  if (numbers.length === 1) {
    const firstDigit = parseInt(numbers[0], 10);
    if (firstDigit > 2) {
      return `0${numbers[0]}:`;
    }
    return numbers;
  }

  if (numbers.length === 2) {
    const hours = parseInt(numbers, 10);
    if (hours > 23) {
      return '23:';
    }
    return `${numbers}:`;
  }

  if (numbers.length === 3) {
    const hours = parseInt(numbers.slice(0, 2), 10);
    const minuteDigit = parseInt(numbers[2], 10);
    const h = hours > 23 ? '23' : numbers.slice(0, 2);
    if (minuteDigit > 5) {
      return `${h}:5`;
    }
    return `${h}:${numbers[2]}`;
  }

  const hours = parseInt(numbers.slice(0, 2), 10);
  const minutes = parseInt(numbers.slice(2, 4), 10);
  const h = hours > 23 ? '23' : numbers.slice(0, 2).padStart(2, '0');
  const m = minutes > 59 ? '59' : numbers.slice(2, 4).padStart(2, '0');
  return `${h}:${m}`;
}

export function isCompleteReportTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Шаг ЧЧ:ММ на delta минут с зациклированием 00:00 ↔ 23:59. Неполное → старт с 00:00. */
export function stepReportTime(value: string, deltaMinutes: number): string {
  const base = isCompleteReportTime(value) ? value : '00:00';
  const [hoursRaw, minutesRaw] = base.split(':');
  const hours = Number(hoursRaw);
  const minutes = Number(minutesRaw);
  const dayMinutes = 24 * 60;
  let total = hours * 60 + minutes + deltaMinutes;
  total = ((total % dayMinutes) + dayMinutes) % dayMinutes;
  const nextHours = Math.floor(total / 60);
  const nextMinutes = total % 60;
  return `${String(nextHours).padStart(2, '0')}:${String(nextMinutes).padStart(2, '0')}`;
}

/** Сегмент каретки в «ЧЧ:ММ» (best practice time-mask / native time). */
export type ReportTimeCaretSegment = 'hours' | 'minutes';

/** Для сегментного редактирования неполное значение → 00:00. */
export function normalizeReportTimeForSegmentEdit(value: string): string {
  return isCompleteReportTime(value) ? value : '00:00';
}

/** Каретка 0–2 → часы, 3–5 → минуты (позиция на «:» относится к часам). */
export function resolveReportTimeSegmentAtCaret(caret: number): ReportTimeCaretSegment {
  return caret <= 2 ? 'hours' : 'minutes';
}

export function getReportTimeSegmentSelection(
  segment: ReportTimeCaretSegment,
): { start: number; end: number } {
  return segment === 'hours' ? { start: 0, end: 2 } : { start: 3, end: 5 };
}

/** ↑/↓ по сегменту: часы 0–23, минуты 0–59, с зацикливанием внутри сегмента. */
export function stepReportTimeAtSegment(
  value: string,
  segment: ReportTimeCaretSegment,
  delta: number,
): string {
  const base = normalizeReportTimeForSegmentEdit(value);
  const [hoursRaw, minutesRaw] = base.split(':');
  let hours = Number(hoursRaw);
  let minutes = Number(minutesRaw);
  if (segment === 'hours') {
    hours = ((hours + delta) % 24 + 24) % 24;
  } else {
    minutes = ((minutes + delta) % 60 + 60) % 60;
  }
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function clampReportTimeFixed(value: string): string {
  const digits = value.replace(/\D/g, '').padEnd(4, '0').slice(0, 4);
  let hours = Number(digits.slice(0, 2));
  let minutes = Number(digits.slice(2, 4));
  if (!Number.isFinite(hours) || hours > 23) hours = 23;
  if (!Number.isFinite(minutes) || minutes > 59) minutes = 59;
  if (hours < 0) hours = 0;
  if (minutes < 0) minutes = 0;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function resolveDigitWriteIndex(caret: number): number {
  let writeAt = caret;
  if (writeAt < 0) writeAt = 0;
  if (writeAt >= 5) writeAt = 4;
  if (writeAt === 2) writeAt = 3;
  return writeAt;
}

/**
 * Overwrite-цифра в фиксированной маске ЧЧ:ММ (без сдвига символов).
 * Каретка переходит на следующий разряд, «:» пропускается.
 */
export function replaceReportTimeDigitAtCaret(
  value: string,
  caret: number,
  digit: string,
): { value: string; caret: number } {
  if (!/^\d$/.test(digit)) {
    return { value: normalizeReportTimeForSegmentEdit(value), caret };
  }
  const chars = normalizeReportTimeForSegmentEdit(value).split('');
  const writeAt = resolveDigitWriteIndex(caret);
  chars[writeAt] = digit;
  const next = clampReportTimeFixed(chars.join(''));
  let nextCaret = writeAt + 1;
  if (nextCaret === 2) nextCaret = 3;
  if (nextCaret > 5) nextCaret = 5;
  return { value: next, caret: nextCaret };
}

/**
 * Backspace в маске: затирает цифру слева от каретки в «0» без сдвига остальных.
 * На «:» только переносит каретку влево.
 */
export function backspaceReportTimeAtCaret(
  value: string,
  caret: number,
  selectionEnd = caret,
): { value: string; caret: number } {
  const base = normalizeReportTimeForSegmentEdit(value);
  if (selectionEnd > caret) {
    const chars = base.split('');
    for (let i = caret; i < selectionEnd && i < chars.length; i += 1) {
      if (i !== 2) chars[i] = '0';
    }
    return { value: clampReportTimeFixed(chars.join('')), caret };
  }
  if (caret <= 0) return { value: base, caret: 0 };
  const deleteAt = caret - 1;
  if (deleteAt === 2) {
    return { value: base, caret: 2 };
  }
  const chars = base.split('');
  chars[deleteAt] = '0';
  return { value: clampReportTimeFixed(chars.join('')), caret: deleteAt };
}

/** Delete: затирает цифру под/справа от каретки в «0» без сдвига. */
export function deleteReportTimeAtCaret(
  value: string,
  caret: number,
  selectionEnd = caret,
): { value: string; caret: number } {
  const base = normalizeReportTimeForSegmentEdit(value);
  if (selectionEnd > caret) {
    return backspaceReportTimeAtCaret(value, caret, selectionEnd);
  }
  if (caret >= 5) return { value: base, caret: 5 };
  let deleteAt = caret;
  if (deleteAt === 2) deleteAt = 3;
  const chars = base.split('');
  chars[deleteAt] = '0';
  return { value: clampReportTimeFixed(chars.join('')), caret };
}
