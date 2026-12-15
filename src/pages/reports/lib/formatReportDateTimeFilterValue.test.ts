import { describe, expect, it } from '@jest/globals';

import { isValidReportDateTimeBetweenRange } from './formatReportDateTimeFilterValue';

describe('isValidReportDateTimeBetweenRange', () => {
  it('requires end strictly after start', () => {
    expect(
      isValidReportDateTimeBetweenRange(
        '2026-01-10T10:00:00.000Z',
        '2026-01-11T10:00:00.000Z',
      ),
    ).toBe(true);
    expect(
      isValidReportDateTimeBetweenRange(
        '2026-01-11T10:00:00.000Z',
        '2026-01-10T10:00:00.000Z',
      ),
    ).toBe(false);
    expect(
      isValidReportDateTimeBetweenRange(
        '2026-01-10T10:00:00.000Z',
        '2026-01-10T10:00:00.000Z',
      ),
    ).toBe(false);
  });

  it('returns false when a slot is empty', () => {
    expect(isValidReportDateTimeBetweenRange('2026-01-10T10:00:00.000Z', '')).toBe(false);
    expect(isValidReportDateTimeBetweenRange(null, '2026-01-10T10:00:00.000Z')).toBe(false);
  });
});
