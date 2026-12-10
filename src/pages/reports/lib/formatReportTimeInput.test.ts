import { describe, expect, it } from '@jest/globals';

import {
  backspaceReportTimeAtCaret,
  replaceReportTimeDigitAtCaret,
  resolveReportTimeSegmentAtCaret,
  stepReportTime,
  stepReportTimeAtSegment,
} from './formatReportTimeInput';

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

describe('segment time edit', () => {
  it('resolves hours/minutes by caret', () => {
    expect(resolveReportTimeSegmentAtCaret(0)).toBe('hours');
    expect(resolveReportTimeSegmentAtCaret(2)).toBe('hours');
    expect(resolveReportTimeSegmentAtCaret(3)).toBe('minutes');
    expect(resolveReportTimeSegmentAtCaret(5)).toBe('minutes');
  });

  it('steps only the active segment with wrap', () => {
    expect(stepReportTimeAtSegment('10:30', 'hours', 1)).toBe('11:30');
    expect(stepReportTimeAtSegment('23:30', 'hours', 1)).toBe('00:30');
    expect(stepReportTimeAtSegment('10:59', 'minutes', 1)).toBe('10:00');
    expect(stepReportTimeAtSegment('10:00', 'minutes', -1)).toBe('10:59');
  });

  it('overwrites a digit without shifting neighbors', () => {
    expect(replaceReportTimeDigitAtCaret('12:34', 0, '0')).toEqual({
      value: '02:34',
      caret: 1,
    });
    expect(replaceReportTimeDigitAtCaret('12:34', 1, '5')).toEqual({
      value: '15:34',
      caret: 3,
    });
    expect(replaceReportTimeDigitAtCaret('12:34', 3, '5')).toEqual({
      value: '12:54',
      caret: 4,
    });
  });

  it('backspaces a digit to zero without shifting', () => {
    expect(backspaceReportTimeAtCaret('12:34', 1)).toEqual({
      value: '02:34',
      caret: 0,
    });
    expect(backspaceReportTimeAtCaret('12:34', 4)).toEqual({
      value: '12:04',
      caret: 3,
    });
    expect(backspaceReportTimeAtCaret('12:34', 3)).toEqual({
      value: '12:34',
      caret: 2,
    });
  });
});
