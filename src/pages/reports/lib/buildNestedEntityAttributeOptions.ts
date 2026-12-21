import {
  buildDeviceActionAttributeOptions,
  formatDeviceActionEntityListLabel,
  formatDeviceActionOptionLabel,
  readDeviceActionAttributeValues,
} from './deviceActionReportOptions';
import type { ReportVehicleLabelMaps } from './fetchVehicleFrontDataMaps';

import type {
  IAlcolock,
  IAttachmentItems,
  ICar,
  IDeviceAction,
  IUser,
} from '@shared/types/BaseQueryTypes';
import type { Values } from '@shared/ui/search_multiple_select';

import { Formatters } from '@shared/utils/formatters';

import {
  buildCoordinatePairValueOptions,
  isReportCoordinatesCompositePropertyFieldName,
} from './reportCoordinateComposite';
import { isEventsForFrontLevelAttribute } from './eventsForFrontReportOptions';
import { isEntityIdAttribute } from './reportEntityIdAttribute';
import {
  filterReportReferenceRecordsForUi,
  isReportAnonymousUser,
} from './reportAnonymousUser';
import {
  formatReportVehicleCarLabel,
  isReportVehicleCarDisplayAttribute,
  readReportVehicleCarFilterValue,
} from './reportVehicleBindLabel';

/** Единая сортировка опций «Значение» в фильтрах отчёта (ru + numeric). */
export function sortReportSelectValuesByLabel(values: Values): Values {
  return [...values].sort((a, b) =>
    String(a.label).localeCompare(String(b.label), 'ru', { numeric: true }),
  );
}

const USER_GROUP_NAME_ATTR = 'groupMembership.group.name';

const DRIVER_NESTED_SCALAR_ATTRS = new Set([
  'id',
  'licenseCode',
  'licenseIssueDate',
  'licenseExpirationDate',
  'licenseClass',
  'isActive',
]);

function resolveDriverNestedAttribute(attribute: string): string {
  const attr = (attribute ?? '').trim();
  if (!attr || attr.includes('.')) return attr;
  if (attr === 'id') return 'driver.id';
  if (DRIVER_NESTED_SCALAR_ATTRS.has(attr)) return `driver.${attr}`;
  return attr;
}

/** Названия ролей (групп) из groupMembership[].group.name. */
export function extractUserGroupNames(record: unknown): string[] {
  if (record == null || typeof record !== 'object') return [];
  const memberships = (record as Record<string, unknown>).groupMembership;
  if (!Array.isArray(memberships)) return [];

  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of memberships) {
    if (item == null || typeof item !== 'object') continue;
    const group = (item as Record<string, unknown>).group;
    if (group == null || typeof group !== 'object') continue;
    const name = (group as Record<string, unknown>).name;
    if (name == null || name === '') continue;
    const s = String(name);
    if (seen.has(s)) continue;
    seen.add(s);
    names.push(s);
  }
  return names.sort((a, b) => a.localeCompare(b, 'ru'));
}

function readRecordAttribute(record: unknown, attribute: string): string | number | null | undefined {
  if (record == null || typeof record !== 'object') return null;
  if (attribute === USER_GROUP_NAME_ATTR) {
    return null;
  }
  if (attribute === 'id' && 'id' in record) {
    return (record as { id: unknown }).id as string | number;
  }
  if (isReportVehicleCarDisplayAttribute(attribute)) {
    return readReportVehicleCarFilterValue(record);
  }
  if (attribute.includes('.')) {
    const parts = attribute.split('.');
    let cur: unknown = record;
    for (const part of parts) {
      if (cur == null || typeof cur !== 'object' || Array.isArray(cur)) return null;
      cur = (cur as Record<string, unknown>)[part];
    }
    if (cur == null || cur === '') return null;
    if (typeof cur === 'boolean') return cur ? 'true' : 'false';
    if (typeof cur === 'string' || typeof cur === 'number') return cur;
    if (typeof cur === 'object' && !Array.isArray(cur)) {
      const o = cur as Record<string, unknown>;
      if (o.id != null && (o.manufacturer != null || o.model != null || o.registrationNumber != null)) {
        return o.id as string | number;
      }
    }
    return String(cur);
  }
  const value = (record as Record<string, unknown>)[attribute];
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    if (typeof o.label === 'string' && o.label.trim()) return o.label.trim();
    if (typeof o.name === 'string' && o.name.trim()) return o.name.trim();
    if (o.id != null && o.id !== '') return o.id as string | number;
  }
  return null;
}

/** Одно или несколько значений свойства (роли пользователя — по одной на группу). */
function readRecordAttributeValues(
  record: unknown,
  attribute: string,
  referenceEntity?: string,
): (string | number)[] {
  if (referenceEntity === 'DeviceAction') {
    return readDeviceActionAttributeValues(record, attribute);
  }
  if (attribute === USER_GROUP_NAME_ATTR) {
    return extractUserGroupNames(record);
  }
  let readAttribute =
    referenceEntity === 'EventsForFront' && isEventsForFrontLevelAttribute(attribute)
      ? 'level'
      : attribute;
  if (referenceEntity === 'Driver') {
    readAttribute = resolveDriverNestedAttribute(readAttribute);
  }
  const single = readRecordAttribute(record, readAttribute);
  return single != null ? [single] : [];
}

function resolveOptionLabel(
  referenceEntity: string,
  attribute: string,
  value: string,
  record: unknown,
  labelMaps?: ReportVehicleLabelMaps,
): string {
  if (isEntityIdAttribute(attribute)) {
    return value;
  }
  if (isReportVehicleCarDisplayAttribute(attribute)) {
    return formatReportVehicleCarLabel(
      record != null && typeof record === 'object' ? record : undefined,
      value,
    );
  }
  if (referenceEntity === 'Vehicle') {
    if (attribute === 'type') return labelMaps?.types[value] ?? value;
    if (attribute === 'color') return labelMaps?.colors[value] ?? value;
  }
  if (referenceEntity === 'User' && attribute === USER_GROUP_NAME_ATTR) {
    return value;
  }
  if (referenceEntity === 'User' && attribute === 'fullName' && record && typeof record === 'object') {
    const fullName = (record as Record<string, unknown>).fullName;
    if (typeof fullName === 'string' && fullName.trim()) return fullName;
    return Formatters.nameFormatter(record as IUser, false) || value;
  }
  if (referenceEntity === 'Driver' && record && typeof record === 'object') {
    const driver = (record as IUser).driver;
    if (attribute === 'licenseCode' && typeof driver?.licenseCode === 'string' && driver.licenseCode.trim()) {
      return driver.licenseCode.trim();
    }
    const fio = Formatters.nameFormatter(record as IUser, false);
    if (fio && fio !== '-') return fio;
  }
  if (referenceEntity === 'BranchOffice') {
    if (
      (attribute === 'createdBy.id' ||
        attribute === 'createdBy.fullName' ||
        attribute === 'lastModifiedBy.id' ||
        attribute === 'lastModifiedBy.fullName') &&
      record &&
      typeof record === 'object'
    ) {
      const root = attribute.split('.')[0];
      const person = (record as Record<string, unknown>)[root];
      if (person != null && typeof person === 'object' && !Array.isArray(person)) {
        const p = person as Record<string, unknown>;
        if (typeof p.fullName === 'string' && p.fullName.trim()) return p.fullName.trim();
        const parts = [p.surname, p.firstName, p.middleName]
          .map((x) => (typeof x === 'string' ? x.trim() : ''))
          .filter(Boolean);
        if (parts.length) return parts.join(' ');
      }
    }
    if (attribute === 'parentOffice.id' && record && typeof record === 'object') {
      const parent = (record as Record<string, unknown>).parentOffice;
      if (parent != null && typeof parent === 'object' && !Array.isArray(parent)) {
        const name = (parent as { name?: string }).name;
        if (typeof name === 'string' && name.trim()) return name.trim();
      }
    }
  }
  if (referenceEntity === 'DeviceAction') {
    return formatDeviceActionOptionLabel(record, attribute, value);
  }
  return value;
}

/**
 * front-data map: key → русская подпись.
 * В filter.values для типа/цвета ТС уходит подпись, не код key.
 */
function dictionaryToValues(map: Record<string, string>): Values {
  const seen = new Set<string>();
  const values: Values = [];
  for (const label of Object.values(map)) {
    const text = String(label ?? '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    values.push({ value: text, label: text });
  }
  return values.sort((a, b) => String(a.label).localeCompare(String(b.label), 'ru'));
}

/** Опции для мультивыбора «Значения» по выбранному свойству сущности. */
export function buildNestedEntityAttributeOptions(
  records: unknown[],
  referenceEntity: string,
  attribute: string,
  labelMaps?: ReportVehicleLabelMaps,
): Values {
  const visibleRecords = filterReportReferenceRecordsForUi(referenceEntity, records);

  if (isReportCoordinatesCompositePropertyFieldName(attribute)) {
    return buildCoordinatePairValueOptions(visibleRecords);
  }
  if (referenceEntity === 'Vehicle' && attribute === 'color' && labelMaps?.colors) {
    return dictionaryToValues(labelMaps.colors);
  }
  if (referenceEntity === 'Vehicle' && attribute === 'type' && labelMaps?.types) {
    return dictionaryToValues(labelMaps.types);
  }
  if (referenceEntity === 'DeviceAction') {
    return buildDeviceActionAttributeOptions(visibleRecords, attribute);
  }

  let readAttribute =
    referenceEntity === 'EventsForFront' && isEventsForFrontLevelAttribute(attribute)
      ? 'level'
      : attribute;
  if (referenceEntity === 'Driver') {
    readAttribute = resolveDriverNestedAttribute(readAttribute);
  }

  const seen = new Map<string, Values[number]>();

  for (const record of visibleRecords) {
    for (const raw of readRecordAttributeValues(record, readAttribute, referenceEntity)) {
      const value = String(raw);
      if (seen.has(value)) continue;
      seen.set(value, {
        value,
        label: resolveOptionLabel(referenceEntity, attribute, value, record, labelMaps),
      });
    }
  }

  const values = Array.from(seen.values());
  // Алкозамок: порядок как в content API (sort=name с бэка), без localeCompare.
  // Иначе «Наименование» и «Алкозамок» расходятся при одном и том же ответе.
  if ((referenceEntity ?? '').trim() === 'MonitoringDevice') {
    return values;
  }
  return sortReportSelectValuesByLabel(values);
}

/** Подписи чипов выбранных конечных значений. */
export function enrichNestedEntityFilterValues(
  referenceEntity: string,
  attribute: string,
  values: Values,
  records: unknown[],
  labelMaps?: ReportVehicleLabelMaps,
): Values {
  if (!attribute || !values.length) return values;
  const byValue = new Map<string, unknown>();
  for (const r of records) {
    for (const raw of readRecordAttributeValues(r, attribute, referenceEntity)) {
      byValue.set(String(raw), r);
    }
  }
  return values.map((item) => {
    const value = String(item.value);
    const record = byValue.get(value);
    return {
      value,
      label: resolveOptionLabel(referenceEntity, attribute, value, record, labelMaps),
    };
  });
}

/** Список по полю id — value и label совпадают с числовым идентификатором. */
export function recordsToIdOnlyListValues(records: unknown[]): Values {
  return records
    .map((r) => {
      const id = readRecordAttribute(r, 'id');
      if (id == null) return null;
      return { value: id, label: String(id) };
    })
    .filter((x): x is Values[number] => x != null);
}

function formatVehicleBindListLabel(item: IAttachmentItems): string {
  const car = formatReportVehicleCarLabel(item, '');
  const driverAccount = item.driver?.userAccount ?? item.userAction;
  const driver =
    driverAccount != null
      ? Formatters.nameFormatter(driverAccount, false)
      : Formatters.nameFormatter(item, false);
  const parts = [car, driver].filter((part) => part && part !== '—' && part !== '-');
  if (parts.length) return parts.join(' · ');
  return String(item.id);
}

/** Список сущностей (первый контрол) — id + подпись из записи API. */
export function recordsToEntityListValues(referenceEntity: string, records: unknown[]): Values {
  if (referenceEntity === 'Vehicle') {
    return (records as ICar[]).map((car) => ({
      value: car.id,
      label: Formatters.carNameFormatter(car, false, true, false),
    }));
  }
  if (referenceEntity === 'MonitoringDevice') {
    return (records as IAlcolock[]).map((d) => {
      const name = (d.name ?? '').trim();
      const serial = d.serialNumber != null ? String(d.serialNumber).trim() : '';
      const label =
        name && serial ? `${name} (${serial})` : name || serial || String(d.id);
      return { value: d.id, label };
    });
  }
  if (referenceEntity === 'User') {
    return (records as IUser[])
      .filter((u) => !isReportAnonymousUser(u))
      .map((u) => {
      const fio = Formatters.nameFormatter(u, false);
      const email =
        u.email != null && String(u.email).trim() ? String(u.email).trim() : '';
      let label = String(u.id);
      if (fio && fio !== '-' && email) label = `${fio} (${email})`;
      else if (fio && fio !== '-') label = fio;
      else if (email) label = email;
      return { value: u.id, label };
    });
  }
  if (referenceEntity === 'Driver') {
    return (records as IUser[])
      .filter((u) => !isReportAnonymousUser(u))
      .filter((u) => u.driver?.id != null)
      .map((u) => {
        const driverId = u.driver!.id;
        const fio = Formatters.nameFormatter(u, false);
        const license =
          typeof u.driver?.licenseCode === 'string' && u.driver.licenseCode.trim()
            ? u.driver.licenseCode.trim()
            : '';
        let label = fio && fio !== '-' ? fio : String(driverId);
        if (license) label = `${label} (${license})`;
        return { value: driverId, label };
      });
  }
  if (referenceEntity === 'DeviceAction') {
    return records
      .map((r) => {
        const id = readDeviceActionAttributeValues(r, 'id')[0];
        if (id == null) return null;
        return { value: id, label: formatDeviceActionEntityListLabel(r) };
      })
      .filter((x): x is Values[number] => x != null);
  }
  if (referenceEntity === 'BranchOffice') {
    return (records as { id?: number | string; name?: string }[]).map((office) => ({
      value: office.id as number | string,
      label: (office.name ?? '').trim() || String(office.id),
    }));
  }
  if (referenceEntity === 'VehicleBind') {
    return (records as IAttachmentItems[]).map((item) => ({
      value: item.id,
      label: formatVehicleBindListLabel(item),
    }));
  }
  if (referenceEntity === 'AutoServiceHistory') {
    return (records as IDeviceAction[]).map((item) => {
      const date = item.createdAt ? Formatters.formatISODate(item.createdAt) : '';
      const type =
        typeof item.eventType === 'string' ? item.eventType : item.eventType?.label;
      const device = Formatters.alcolocksFormatter(item.device);
      const label = [date, type, device].filter(Boolean).join(' · ') || String(item.id);
      return { value: item.id, label };
    });
  }
  return records
    .map((r) => {
      const id = readRecordAttribute(r, 'id');
      if (id == null) return null;
      const label =
        readRecordAttribute(r, 'name') ??
        readRecordAttribute(r, 'label') ??
        String(id);
      return { value: id, label: String(label) };
    })
    .filter((x): x is Values[number] => x != null);
}
