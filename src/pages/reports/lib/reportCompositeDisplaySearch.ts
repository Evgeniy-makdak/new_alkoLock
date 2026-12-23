import { Formatters } from '@shared/utils/formatters';

import type { ReportFieldDefinition } from '../types/reportApiTypes';

import { isDomainEntityReferencePicker } from './reportDomainEntityPicker';
import { reportFieldAttributeLeaf } from './reportFieldFilterKind';

/**
 * Подпись композита «Алкозамок» / «ТС» собирается на клиенте со скобками:
 * `name (serial)`, `марка модель ( номер )`. Эти скобки в полях бэка нет.
 */
export function isReportCompositeDisplayField(
  referenceEntity: string,
  field: ReportFieldDefinition,
): boolean {
  const ref = (referenceEntity ?? '').trim();
  if (ref !== 'MonitoringDevice' && ref !== 'Vehicle') return false;
  if (reportFieldAttributeLeaf(field.fieldName) === 'fullname') return true;
  return isDomainEntityReferencePicker(ref, field);
}

export function reportSearchHasCompositeDisplayParens(searchQuery: string): boolean {
  return /[()]/.test(searchQuery ?? '');
}

/** Текст для серверного match: скобки подписи убраны, иначе бэк ищет литерал «(». */
export function reportCompositeDisplayBackendSearchQuery(searchQuery: string): string {
  return Formatters.removeExtraSpaces((searchQuery ?? '').replace(/[()]/g, ' '));
}
