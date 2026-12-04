import { describe, expect, it } from '@jest/globals';

import { omitHiddenUngroupedSelectedFields } from './reportColumnVisibility';
import type { ReportQueryRequest } from '../types/reportApiTypes';

describe('omitHiddenUngroupedSelectedFields', () => {
  it('drops a hidden non-aggregated field that is not in groupBy (filter-only)', () => {
    const body: ReportQueryRequest = {
      selectedFields: [
        { fieldName: 'timestamp' },
        { fieldName: 'id', aggregation: 'count' },
        { fieldName: 'user' },
      ],
      filters: [{ fieldName: 'user', operator: 'eq', values: [1050] }],
      groupBy: [{ fieldName: 'timestamp', dateTimeFormat: 'day' }],
    };

    const next = omitHiddenUngroupedSelectedFields(body, ['user']);

    expect(next.selectedFields).toEqual([
      { fieldName: 'timestamp' },
      { fieldName: 'id', aggregation: 'count' },
    ]);
    expect(next.filters).toEqual(body.filters);
    expect(next.groupBy).toEqual(body.groupBy);
  });

  it('keeps hidden fields that are aggregated or listed in groupBy', () => {
    const body: ReportQueryRequest = {
      selectedFields: [
        { fieldName: 'timestamp' },
        { fieldName: 'id', aggregation: 'count' },
        { fieldName: 'user', aggregation: 'count' },
      ],
      filters: [],
      groupBy: [{ fieldName: 'timestamp' }, { fieldName: 'user' }],
    };

    expect(
      omitHiddenUngroupedSelectedFields(body, ['user', 'id']),
    ).toEqual(body);
  });

  it('drops a hidden non-aggregated field even without groupBy', () => {
    const body: ReportQueryRequest = {
      selectedFields: [{ fieldName: 'user' }, { fieldName: 'timestamp' }],
      filters: [{ fieldName: 'user', operator: 'eq', values: [1] }],
    };

    const next = omitHiddenUngroupedSelectedFields(body, ['user']);
    expect(next.selectedFields).toEqual([{ fieldName: 'timestamp' }]);
    expect(next.filters).toEqual(body.filters);
    expect(next.groupBy).toBeUndefined();
  });
});
