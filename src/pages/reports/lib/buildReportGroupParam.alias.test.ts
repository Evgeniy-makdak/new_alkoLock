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
  getReportDateTimeFormatterOptions,
  syncGroupByAliasesFromSelectedFields,
} from './buildReportGroupParam';
import type { ReportFieldDefinition, ReportQueryRequest } from '../types/reportApiTypes';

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

describe('getReportDateTimeFormatterOptions', () => {
  const baseField = {
    label: 'x',
    alias: null,
    type: 'DATE',
    filterable: true,
    sortable: true,
    groupable: true,
    aggregation: null,
    availableOperations: [],
    availableFunctions: [],
  } satisfies Omit<ReportFieldDefinition, 'fieldName'>;

  it('reads availableDateFormatters for DATE fields', () => {
    const options = getReportDateTimeFormatterOptions({
      ...baseField,
      fieldName: 'birthDate',
      availableDateFormatters: [
        { code: 'day', label: 'Дни' },
        { code: 'month', label: 'Месяцы' },
        { code: 'year', label: 'Годы' },
      ],
    });
    expect(options.map((op) => op.code)).toEqual(['day', 'month', 'year']);
  });

  it('prefers availableDateTimeFormatters over availableDateFormatters', () => {
    const options = getReportDateTimeFormatterOptions({
      ...baseField,
      fieldName: 'timestamp',
      type: 'DATETIME',
      availableDateTimeFormatters: [
        { code: 'minute', label: 'Минуты' },
        { code: 'day', label: 'Дни' },
      ],
      availableDateFormatters: [{ code: 'year', label: 'Годы' }],
    });
    expect(options.map((op) => op.code)).toEqual(['minute', 'day']);
  });

  it('returns empty when neither formatter list is present', () => {
    expect(
      getReportDateTimeFormatterOptions({
        ...baseField,
        fieldName: 'surname',
        type: 'TEXT',
      }),
    ).toEqual([]);
  });
});
