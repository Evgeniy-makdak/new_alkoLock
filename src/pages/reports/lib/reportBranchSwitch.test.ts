import { describe, expect, it } from '@jest/globals';

import { readReportQueryBranchId, replaceReportQueryBranchId } from './reportBranchSwitch';

describe('replaceReportQueryBranchId', () => {
  it('replaces the implicit branch filter and keeps other filters', () => {
    const next = replaceReportQueryBranchId(
      {
        selectedFields: [{ fieldName: 'timestamp' }],
        filters: [
          { fieldName: 'branch.id', operator: 'in', values: [20], group: 1 },
          { fieldName: 'timestamp', operator: 'gte', values: ['2026-01-01'], group: 1 },
        ],
      },
      'DeviceEvent',
      35,
    );

    expect(next.filters).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [35], group: 1 },
      { fieldName: 'timestamp', operator: 'gte', values: ['2026-01-01'], group: 1 },
    ]);
    expect(next.selectedFields).toEqual([{ fieldName: 'timestamp' }]);
  });

  it('uses assignment.branch.id for vehicle reports', () => {
    const next = replaceReportQueryBranchId(
      {
        selectedFields: [{ fieldName: 'id' }],
        filters: [{ fieldName: 'assignment.branch.id', operator: 'in', values: [20] }],
      },
      'Vehicle',
      7,
    );

    expect(next.filters).toEqual([
      { fieldName: 'assignment.branch.id', operator: 'in', values: [7] },
    ]);
  });

  it('reads the formed report branch from the canonical filter', () => {
    expect(
      readReportQueryBranchId(
        {
          selectedFields: [{ fieldName: 'timestamp' }],
          filters: [{ fieldName: 'branch.id', operator: 'in', values: [20] }],
        },
        'DeviceEvent',
      ),
    ).toBe(20);
  });
});
