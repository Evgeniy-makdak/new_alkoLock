import { Formatters } from '@shared/utils/formatters';

import { reportFieldAttributeLeaf } from './reportFieldFilterKind';

/**
 * Reports «Фильтрация» only: поле-специфичный `*.contains` без композитного
 * `searchQuery` → any.match / all.match (см. getUrlForQueries).
 * Не меняет глобальные URL-билдеры списков.
 */
export function buildReportDomainAttributeContainsQuery(
  referenceEntity: string | undefined,
  fieldName: string | undefined,
  searchQuery: string | undefined,
): string | null {
  const match = Formatters.removeExtraSpaces(searchQuery ?? '');
  if (!match) return null;

  const ref = (referenceEntity ?? '').trim();
  const leaf = reportFieldAttributeLeaf(fieldName);
  if (!ref || !leaf) return null;

  const path = resolveAttributeContainsPath(ref, leaf);
  if (!path) return null;

  return `&any.${path}.contains=${encodeURIComponent(match)}`;
}

function resolveAttributeContainsPath(
  referenceEntity: string,
  leaf: string,
): string | null {
  if (referenceEntity === 'MonitoringDevice') {
    if (leaf === 'serialnumber') return 'serialNumber';
    if (leaf === 'name') return 'name';
    return null;
  }

  if (referenceEntity === 'Vehicle') {
    if (leaf === 'vin') return 'vin';
    if (leaf === 'manufacturer') return 'manufacturer';
    if (leaf === 'model') return 'model';
    if (leaf === 'registrationnumber') return 'registrationNumber';
    return null;
  }

  if (referenceEntity === 'User' || referenceEntity === 'Driver') {
    if (leaf === 'surname') return 'surname';
    if (leaf === 'firstname') return 'firstName';
    if (leaf === 'middlename') return 'middleName';
    if (leaf === 'email') return 'email';
    if (leaf === 'phone') return 'phone';
    if (leaf === 'licensecode') return 'driver.licenseCode';
    // «Пользователь» / fullName: FIO-match без any.email (12.2).
    if (leaf === 'fullname') return 'match';
    return null;
  }

  return null;
}
