import { describe, expect, it } from '@jest/globals';

import { stepReportTime } from './formatReportTimeInput';

describe('stepReportTime', () => {
  it('steps minutes and wraps across midnight', () => {
    expect(stepReportTime('00:00', -1)).toBe('23:59');
    expect(stepReportTime('23:59', 1)).toBe('00:00');
    expect(stepReportTime('12:00', 1)).toBe('12:01');
    expect(stepReportTime('12:00', -1)).toBe('11:59');
  });

  it('starts from 00:00 when value is incomplete', () => {
    expect(stepReportTime('', 1)).toBe('00:01');
    expect(stepReportTime('12', -1)).toBe('23:59');
  });
});
