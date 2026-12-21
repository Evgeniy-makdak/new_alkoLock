import { describe, expect, it } from '@jest/globals';

import { buildReportDomainAttributeContainsQuery } from './buildReportDomainAttributeContainsQuery';

describe('buildReportDomainAttributeContainsQuery', () => {
  it('builds MonitoringDevice serialNumber contains without composite match', () => {
    expect(
      buildReportDomainAttributeContainsQuery('MonitoringDevice', 'serialNumber', 'Bi'),
    ).toBe('&any.serialNumber.contains=Bi');
  });

  it('builds User surname / fullName (match without email)', () => {
    expect(buildReportDomainAttributeContainsQuery('User', 'surname', 'Ива')).toBe(
      '&any.surname.contains=%D0%98%D0%B2%D0%B0',
    );
    expect(buildReportDomainAttributeContainsQuery('User', 'fullName', 'Ива')).toBe(
      '&any.match.contains=%D0%98%D0%B2%D0%B0',
    );
  });

  it('builds Vehicle manufacturer / vin', () => {
    expect(buildReportDomainAttributeContainsQuery('Vehicle', 'manufacturer', 'Toy')).toBe(
      '&any.manufacturer.contains=Toy',
    );
    expect(buildReportDomainAttributeContainsQuery('Vehicle', 'vin', 'XTA')).toBe(
      '&any.vin.contains=XTA',
    );
  });

  it('returns null for empty search or unsupported field', () => {
    expect(buildReportDomainAttributeContainsQuery('MonitoringDevice', 'serialNumber', '')).toBe(
      null,
    );
    expect(buildReportDomainAttributeContainsQuery('MonitoringDevice', 'mode', 'Bi')).toBe(null);
    expect(buildReportDomainAttributeContainsQuery('DeviceEvent', 'serialNumber', 'Bi')).toBe(
      null,
    );
  });
});
