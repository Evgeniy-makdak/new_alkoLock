import { describe, expect, it, jest } from '@jest/globals';

jest.mock('./deviceActionReportOptions', () => ({
  formatDeviceNameSerialLabel: () => '',
}));
jest.mock('./eventsForFrontReportOptions', () => ({
  isEventsForFrontTypeListAttribute: () => false,
  resolveEventsForFrontLevelFilterApiFieldName: (fieldName: string) => fieldName,
}));

import {
  finalizeReportQueryBodyForGroupBy,
  syncGroupByAliasesFromSelectedFields,
} from './buildReportGroupParam';
import type { ReportQueryRequest } from '../types/reportApiTypes';

describe('syncGroupByAliasesFromSelectedFields', () => {
  it('does not steal COUNT-clone alias for groupBy of the bare original', () => {
    const groupBy = syncGroupByAliasesFromSelectedFields(
      [{ fieldName: 'user' }],
      [
        { fieldName: 'user', label: 'Пользователь -> Пользователь' },
        {
          fieldName: 'user',
          label: 'Пользователь -> Пользователь_1',
          alias: 'user_1',
          aggregation: 'count',
        },
      ],
    );

    expect(groupBy).toEqual([{ fieldName: 'user' }]);
  });

  it('copies alias from the single bare selected field', () => {
    expect(
      syncGroupByAliasesFromSelectedFields(
        [{ fieldName: 'user' }],
        [{ fieldName: 'user', alias: 'driver' }],
      ),
    ).toEqual([{ fieldName: 'user', alias: 'driver' }]);
  });
});

describe('finalizeReportQueryBodyForGroupBy with original+COUNT clone', () => {
  it('keeps bare original in groupBy without the clone alias', () => {
    const body: ReportQueryRequest = {
      selectedFields: [
        { fieldName: 'timestamp', aggregation: 'count' },
        { fieldName: 'user', label: 'Пользователь -> Пользователь' },
        {
          fieldName: 'user',
          label: 'Пользователь -> Пользователь_1',
          alias: 'user_1',
          aggregation: 'count',
        },
      ],
      filters: [],
      groupBy: [{ fieldName: 'user' }],
    };

    const finalized = finalizeReportQueryBodyForGroupBy(body);

    expect(finalized.groupBy).toEqual([{ fieldName: 'user' }]);
    const bare = finalized.selectedFields?.find(
      (field) => field.fieldName === 'user' && !String(field.alias ?? '').trim(),
    );
    const counted = finalized.selectedFields?.find(
      (field) => field.fieldName === 'user' && field.alias === 'user_1',
    );
    expect(bare).toBeTruthy();
    expect(String(bare?.aggregation ?? '').trim()).toBe('');
    expect(counted?.aggregation).toBe('count');
  });
});
