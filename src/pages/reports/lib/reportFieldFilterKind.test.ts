import { describe, expect, it } from '@jest/globals';

import type { ReportFieldDefinition } from '../types/reportApiTypes';
import {
  isReportDomainScalarAttributeSearch,
  isReportFreeTextField,
  isReportMonitoringDeviceScalarAttributeSearch,
  isReportPhoneFilterAttribute,
  isReportUserScalarAttributeSearch,
  isReportVehicleScalarAttributeSearch,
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

describe('isReportUserScalarAttributeSearch', () => {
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
    'fullName',
    'user.fullName',
  ])('uses attribute contains search for %s', (name) => {
    expect(isReportUserScalarAttributeSearch(name)).toBe(true);
  });

  it.each(['id', 'groupMembership.group.name', 'licenseClass', ''])(
    'does not treat %s as attribute search',
    (name) => {
      expect(isReportUserScalarAttributeSearch(name)).toBe(false);
    },
  );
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

describe('isReportVehicleScalarAttributeSearch', () => {
  it.each(['vin', 'manufacturer', 'model', 'registrationNumber', 'vehicle.model'])(
    'uses attribute contains for %s',
    (name) => {
      expect(isReportVehicleScalarAttributeSearch(name)).toBe(true);
    },
  );

  it.each(['color', 'type', 'id', ''])('ignores %s', (name) => {
    expect(isReportVehicleScalarAttributeSearch(name)).toBe(false);
  });
});

describe('isReportMonitoringDeviceScalarAttributeSearch', () => {
  it.each(['serialNumber', 'device.serialNumber', 'name', 'monitoringDevice.name'])(
    'uses attribute contains for %s',
    (name) => {
      expect(isReportMonitoringDeviceScalarAttributeSearch(name)).toBe(true);
    },
  );

  it.each(['mode', 'id', ''])('ignores %s', (name) => {
    expect(isReportMonitoringDeviceScalarAttributeSearch(name)).toBe(false);
  });
});

describe('isReportDomainScalarAttributeSearch', () => {
  it('routes by reference entity', () => {
    expect(isReportDomainScalarAttributeSearch('MonitoringDevice', 'serialNumber')).toBe(true);
    expect(isReportDomainScalarAttributeSearch('Vehicle', 'manufacturer')).toBe(true);
    expect(isReportDomainScalarAttributeSearch('User', 'fullName')).toBe(true);
    expect(isReportDomainScalarAttributeSearch('MonitoringDevice', 'mode')).toBe(false);
    expect(isReportDomainScalarAttributeSearch('DeviceEvent', 'serialNumber')).toBe(false);
  });
});
