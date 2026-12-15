import { describe, expect, it } from '@jest/globals';

import type { ReportFieldDefinition } from '../types/reportApiTypes';
import {
  isReportFreeTextField,
  isReportPhoneFilterAttribute,
  isReportUserScalarClientFilterAttribute,
  isReportVinFilterAttribute,
} from './reportFieldFilterKind';

function field(type: string): ReportFieldDefinition {
  return {
    fieldName: 'value',
    label: 'Значение',
    alias: null,
    type,
    filterable: true,
    sortable: true,
    groupable: true,
    selectable: true,
    aggregation: null,
    availableOperations: [],
    availableFunctions: [],
  };
}

describe('isReportFreeTextField', () => {
  it.each(['TEXT', 'STRING', 'VARCHAR', 'VARCHAR(255)', 'NVARCHAR(255)', 'CLOB'])(
    'allows free text for %s fields',
    (type) => {
      expect(isReportFreeTextField(field(type))).toBe(true);
    },
  );

  it.each(['ENUM', 'BOOLEAN', 'INTEGER'])('does not allow free text for %s fields', (type) => {
    expect(isReportFreeTextField(field(type))).toBe(false);
  });
});

describe('isReportPhoneFilterAttribute', () => {
  it.each(['phone', 'user.phone', 'initiator.phone', 'Phone'])(
    'detects phone attribute %s',
    (name) => {
      expect(isReportPhoneFilterAttribute(name)).toBe(true);
    },
  );

  it.each(['email', 'fullName', 'user.email', ''])('ignores non-phone %s', (name) => {
    expect(isReportPhoneFilterAttribute(name)).toBe(false);
  });
});

describe('isReportUserScalarClientFilterAttribute', () => {
  it.each([
    'firstName',
    'user.firstName',
    'surname',
    'middleName',
    'user.middleName',
    'email',
    'user.email',
    'phone',
    'licenseCode',
    'driver.licenseCode',
  ])('uses client substring filter for %s', (name) => {
    expect(isReportUserScalarClientFilterAttribute(name)).toBe(true);
  });

  it.each([
    'fullName',
    'user.fullName',
    'id',
    'groupMembership.group.name',
    'licenseClass',
    '',
  ])('does not treat %s as scalar client filter', (name) => {
    expect(isReportUserScalarClientFilterAttribute(name)).toBe(false);
  });
});

describe('isReportVinFilterAttribute', () => {
  it.each(['vin', 'vehicle.vin', 'VIN'])('detects VIN attribute %s', (name) => {
    expect(isReportVinFilterAttribute(name)).toBe(true);
  });

  it.each(['registrationNumber', 'manufacturer', 'email', ''])(
    'ignores non-VIN %s',
    (name) => {
      expect(isReportVinFilterAttribute(name)).toBe(false);
    },
  );
});
