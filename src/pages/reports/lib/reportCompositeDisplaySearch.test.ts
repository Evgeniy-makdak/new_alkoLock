import { describe, expect, it } from '@jest/globals';

import type { ReportFieldDefinition } from '../types/reportApiTypes';

import {
  isReportCompositeDisplayField,
  reportCompositeDisplayBackendSearchQuery,
  reportSearchHasCompositeDisplayParens,
} from './reportCompositeDisplaySearch';

function field(
  fieldName: string,
  extra?: Partial<ReportFieldDefinition>,
): ReportFieldDefinition {
  return {
    fieldName,
    label: fieldName,
    alias: null,
    type: 'TEXT',
    filterable: true,
    sortable: true,
    groupable: true,
    selectable: true,
    aggregation: null,
    availableOperations: [],
    availableFunctions: [],
    ...extra,
  };
}

describe('reportCompositeDisplaySearch', () => {
  it('detects parentheses that exist only in the composite label', () => {
    expect(reportSearchHasCompositeDisplayParens('(')).toBe(true);
    expect(reportSearchHasCompositeDisplayParens('(1')).toBe(true);
    expect(reportSearchHasCompositeDisplayParens('BI12')).toBe(false);
  });

  it('strips display parentheses before the backend match query', () => {
    expect(reportCompositeDisplayBackendSearchQuery('(')).toBe('');
    expect(reportCompositeDisplayBackendSearchQuery('(1')).toBe('1');
    expect(reportCompositeDisplayBackendSearchQuery('BI (12)')).toBe('BI 12');
  });

  it('applies only to alcolock and vehicle composite labels', () => {
    expect(isReportCompositeDisplayField('MonitoringDevice', field('fullName'))).toBe(true);
    expect(isReportCompositeDisplayField('Vehicle', field('vehicle.fullName'))).toBe(true);
    expect(
      isReportCompositeDisplayField(
        'MonitoringDevice',
        field('device', { type: 'ENTITY', referenceEntity: 'MonitoringDevice' }),
      ),
    ).toBe(true);
    expect(isReportCompositeDisplayField('MonitoringDevice', field('serialNumber'))).toBe(false);
    expect(isReportCompositeDisplayField('Vehicle', field('registrationNumber'))).toBe(false);
    expect(isReportCompositeDisplayField('User', field('fullName'))).toBe(false);
  });
});
