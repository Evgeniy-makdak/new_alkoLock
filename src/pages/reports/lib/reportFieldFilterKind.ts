import type { ReportFieldDefinition } from '../types/reportApiTypes';

export function isReportBooleanField(field: ReportFieldDefinition): boolean {
  return (field.type ?? '').toUpperCase().trim() === 'BOOLEAN';
}

/** Text fields may accept values that are not present in the autocomplete options. */
export function isReportFreeTextField(field: ReportFieldDefinition | undefined): boolean {
  const type = (field?.type ?? '').toUpperCase().trim();
  return (
    type === 'TEXT' ||
    type === 'STRING' ||
    type === 'CHAR' ||
    type === 'NCHAR' ||
    type === 'CLOB' ||
    type === 'LONGTEXT' ||
    type === 'MEDIUMTEXT' ||
    type.startsWith('VARCHAR') ||
    type.startsWith('NVARCHAR')
  );
}

export function reportFieldAttributeLeaf(fieldName: string | undefined): string {
  const name = (fieldName ?? '').trim().toLowerCase();
  if (!name) return '';
  return name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
}

/** Телефон в фильтре отчёта (selectionOnly и т.п.). */
export function isReportPhoneFilterAttribute(fieldName: string | undefined): boolean {
  return reportFieldAttributeLeaf(fieldName) === 'phone';
}

/**
 * Скаляры User/Driver: композитный Users `searchQuery` (any.match + any.email)
 * нельзя использовать для выпадающего списка «Значение» в фильтрах отчёта.
 * Вместо этого — поле-специфичный any.<field>.contains (см. buildReportDomainAttributeContainsQuery).
 * licenseCode — «Номер ВУ» (не licenseClass).
 */
export function isReportUserScalarAttributeSearch(
  fieldName: string | undefined,
): boolean {
  const leaf = reportFieldAttributeLeaf(fieldName);
  return (
    leaf === 'phone' ||
    leaf === 'firstname' ||
    leaf === 'surname' ||
    leaf === 'middlename' ||
    leaf === 'email' ||
    leaf === 'licensecode' ||
    leaf === 'fullname'
  );
}

/** @deprecated alias — прежнее имя после клиентского подхода */
export const isReportUserScalarClientFilterAttribute = isReportUserScalarAttributeSearch;

/** VIN: Vehicles searchQuery = all.match, не vin.contains. */
export function isReportVinFilterAttribute(fieldName: string | undefined): boolean {
  return reportFieldAttributeLeaf(fieldName) === 'vin';
}

/** Члены композита ТС: нужен any.<field>.contains, не all.match. */
export function isReportVehicleScalarAttributeSearch(
  fieldName: string | undefined,
): boolean {
  const leaf = reportFieldAttributeLeaf(fieldName);
  return (
    leaf === 'vin' ||
    leaf === 'manufacturer' ||
    leaf === 'model' ||
    leaf === 'registrationnumber'
  );
}

/** @deprecated alias */
export const isReportVehicleScalarClientFilterAttribute = isReportVehicleScalarAttributeSearch;

/** Члены композита «Алкозамок»: any.serialNumber / any.name, не any.match. */
export function isReportMonitoringDeviceScalarAttributeSearch(
  fieldName: string | undefined,
): boolean {
  const leaf = reportFieldAttributeLeaf(fieldName);
  return leaf === 'serialnumber' || leaf === 'name';
}

/** @deprecated alias */
export const isReportMonitoringDeviceScalarClientFilterAttribute =
  isReportMonitoringDeviceScalarAttributeSearch;

/**
 * В фильтрах отчёта для этих скаляров нельзя слать композитный searchQuery —
 * только поле-специфичный contains (сервер).
 */
export function isReportDomainScalarAttributeSearch(
  referenceEntity: string | undefined,
  fieldName: string | undefined,
): boolean {
  const ref = (referenceEntity ?? '').trim();
  if (ref === 'User' || ref === 'Driver') {
    return isReportUserScalarAttributeSearch(fieldName);
  }
  if (ref === 'Vehicle') {
    return isReportVehicleScalarAttributeSearch(fieldName);
  }
  if (ref === 'MonitoringDevice') {
    return isReportMonitoringDeviceScalarAttributeSearch(fieldName);
  }
  return false;
}

/** @deprecated alias */
export const isReportDomainScalarClientFilterAttribute = isReportDomainScalarAttributeSearch;

function coordinateFieldLeafName(fieldName: string): string {
  const lower = fieldName.toLowerCase();
  const leaf = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : lower;
  return leaf;
}

/** Широта / долгота (latitude, longitude). */
export function isReportCoordinateField(field: ReportFieldDefinition): boolean {
  const leaf = coordinateFieldLeafName(field.fieldName);
  return leaf === 'latitude' || leaf === 'longitude';
}

/** Числовые поля и `*.id` — в query уходит number, не строка. */
export function isReportNumericFilterField(field: ReportFieldDefinition): boolean {
  const type = (field.type ?? '').toUpperCase();
  if (
    type === 'NUMBER' ||
    type === 'INTEGER' ||
    type === 'INT' ||
    type === 'LONG' ||
    type === 'ID'
  ) {
    return true;
  }
  const name = field.fieldName.toLowerCase();
  const leaf = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
  return leaf === 'id';
}

/** Год выпуска и т.п. — только год (число), не Instant/датапикер. */
export function isReportYearOnlyField(field: ReportFieldDefinition): boolean {
  const type = (field.type ?? '').toUpperCase();
  if (type === 'YEAR') return true;
  const name = field.fieldName.toLowerCase();
  return name === 'year' || name.endsWith('.year');
}

/** Только время суток (LOCAL_TIME), без полной даты. */
export function isReportTimeOnlyField(field: ReportFieldDefinition): boolean {
  const type = (field.type ?? '').toUpperCase();
  if (type === 'LOCAL_TIME' || type === 'TIME') return true;
  if (type.includes('TIME') && !type.includes('DATE') && !type.includes('STAMP')) {
    return true;
  }
  return false;
}

/** Полная дата-время (Instant на бэкенде). */
export function isReportDateTimeField(field: ReportFieldDefinition): boolean {
  if (isReportYearOnlyField(field)) {
    return false;
  }
  const type = (field.type ?? '').toUpperCase();
  if (type.includes('TIMESTAMP') || type.includes('DATETIME') || type.includes('INSTANT')) {
    return true;
  }
  const name = field.fieldName.toLowerCase();
  return name.includes('timestamp') || name === 'occurredat' || name === 'createdat';
}

/** @deprecated используйте isReportTimeOnlyField / isReportDateTimeField */
export function isReportTimeFilterField(field: ReportFieldDefinition): boolean {
  return isReportTimeOnlyField(field) || isReportDateTimeField(field);
}
