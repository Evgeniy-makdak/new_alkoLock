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

/** Шаг ЧЧ:ММ на delta минут с зацикливанием 00:00 ↔ 23:59. Неполное → старт с 00:00. */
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
