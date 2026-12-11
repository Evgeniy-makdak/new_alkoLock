import { describe, expect, it } from '@jest/globals';

import {
  finalizeReportCoordinateInput,
  formatReportCoordinateInput,
  isAcceptableReportCoordinateFilterValue,
  isReportCoordinateInRange,
  isValidReportCoordinateBetweenRange,
} from './formatReportCoordinateInput';

describe('formatReportCoordinateInput', () => {
  it('masks latitude with 2 integer digits and optional minus', () => {
    expect(formatReportCoordinateInput('5', 'latitude')).toBe('5');
    expect(formatReportCoordinateInput('59', 'latitude')).toBe('59.');
    expect(formatReportCoordinateInput('5912', 'latitude')).toBe('59.12');
    expect(formatReportCoordinateInput('-59123456789', 'latitude')).toBe('-59.1234567');
  });

  it('masks longitude with 3 integer digits', () => {
    expect(formatReportCoordinateInput('30', 'longitude')).toBe('30');
    expect(formatReportCoordinateInput('300', 'longitude')).toBe('300.');
    expect(formatReportCoordinateInput('03000875', 'longitude')).toBe('030.00875');
  });

  it('keeps leading minus and strips other non-digits', () => {
    expect(formatReportCoordinateInput('-12ab', 'latitude')).toBe('-12.');
    expect(formatReportCoordinateInput('ab12.3x', 'latitude')).toBe('12.3');
  });
});

describe('finalize and range', () => {
  it('pads fractional digits to 7 and strips leading integer zeros', () => {
    expect(finalizeReportCoordinateInput('59.12', 'latitude')).toBe('59.1200000');
    expect(finalizeReportCoordinateInput('030.00875', 'longitude')).toBe('30.0087500');
    expect(finalizeReportCoordinateInput('-5', 'latitude')).toBe('-5.0000000');
  });

  it('validates latitude ±90 and longitude ±180', () => {
    expect(isReportCoordinateInRange('90.0000000', 'latitude')).toBe(true);
    expect(isReportCoordinateInRange('90.0000001', 'latitude')).toBe(false);
    expect(isReportCoordinateInRange('-180.0000000', 'longitude')).toBe(true);
    expect(isReportCoordinateInRange('-181.0000000', 'longitude')).toBe(false);
  });

  it('requires between end greater than start', () => {
    expect(isValidReportCoordinateBetweenRange('10', '20', 'latitude')).toBe(true);
    expect(isValidReportCoordinateBetweenRange('20', '10', 'latitude')).toBe(false);
    expect(isValidReportCoordinateBetweenRange('10', '10', 'latitude')).toBe(false);
  });

  it('rejects incomplete/out-of-range as unacceptable when non-empty', () => {
    expect(isAcceptableReportCoordinateFilterValue('', 'latitude')).toBe(true);
    expect(isAcceptableReportCoordinateFilterValue('-', 'latitude')).toBe(false);
    expect(isAcceptableReportCoordinateFilterValue('91', 'latitude')).toBe(false);
    expect(isAcceptableReportCoordinateFilterValue('59.1', 'latitude')).toBe(true);
  });
});
