import { describe, expect, it } from '@jest/globals';

import type { ReportFieldDefinition } from '../types/reportApiTypes';

import { resolveNestedEntityValueLoadKind } from './reportNestedEntityValueOptions';

function field(partial: Partial<ReportFieldDefinition> & { fieldName: string }): ReportFieldDefinition {
  return {
    label: partial.label ?? partial.fieldName,
    alias: null,
    type: partial.type ?? 'DOUBLE',
    filterable: true,
    sortable: true,
    groupable: true,
    selectable: true,
    aggregation: null,
    availableOperations: [],
    availableFunctions: [],
    referenceEntity: partial.referenceEntity ?? null,
    ...partial,
  };
}

describe('resolveNestedEntityValueLoadKind — coordinates', () => {
  it('uses masked text input for latitude/longitude even on DeviceEvent', () => {
    expect(
      resolveNestedEntityValueLoadKind(field({ fieldName: 'latitude', type: 'DOUBLE' }), 'DeviceEvent'),
    ).toBe('coordinate');
    expect(
      resolveNestedEntityValueLoadKind(field({ fieldName: 'longitude' }), 'DeviceEvent'),
    ).toBe('coordinate');
  });

  it('uses masked pair input for composite coordinates', () => {
    expect(
      resolveNestedEntityValueLoadKind(
        field({ fieldName: '__composite.Coordinates', type: 'TEXT' }),
        'DeviceEvent',
      ),
    ).toBe('coordinatePairInput');
  });

  it('does not divert unrelated domain fields away from domainList', () => {
    expect(
      resolveNestedEntityValueLoadKind(field({ fieldName: 'phone', type: 'STRING' }), 'User'),
    ).toBe('domainList');
  });
});
