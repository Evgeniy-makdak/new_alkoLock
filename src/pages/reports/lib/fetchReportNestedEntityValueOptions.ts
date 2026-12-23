import { AlcolocksApi, EventsApi } from '@shared/api/baseQuerys';
import { appStore } from '@shared/model/app_store/AppStore';
import type { IDeviceAction } from '@shared/types/BaseQueryTypes';
import type { Values } from '@shared/ui/search_multiple_select';
import { Formatters } from '@shared/utils/formatters';

import { fetchBranchOfficesForReport } from './branchOfficeReportOptions';
import { buildDomainListValuesForAttribute } from './buildDomainListValuesForAttribute';
import { fetchAllReportReferencePages } from './fetchAllReportReferencePages';
import { fetchVehicleDriverAllotmentsForReportFilter } from './fetchVehicleDriverAllotmentsForReportFilter';
import {
  fetchDriverLicenceClassFilterValueOptions,
  isReportDriverLicenceClassAttribute,
} from './fetchDriverLicenceClassOptions';
import {
  SERVICE_HISTORY_RESULT_REFERENCE_ENTITY,
  fetchEventClassesForReport,
  fetchEventTypesForReport,
  fetchEventsForFrontFilterValueOptions,
  fetchServiceHistoryResultFilterValueOptions,
  isEventsForFrontLevelAttribute,
  shouldUseEventsForFrontTypeListApi,
} from './eventsForFrontReportOptions';
import { isEntityIdAttribute } from './reportEntityIdAttribute';
import { fetchDeviceActionsForReport } from './deviceActionReportOptions';
import {
  fetchReportDomainEntityRecords,
  isReportDomainListEntityName,
} from './fetchReportDomainEntityRecords';
import { buildReportDomainAttributeContainsQuery } from './buildReportDomainAttributeContainsQuery';
import {
  isReportCompositeDisplayField,
  reportCompositeDisplayBackendSearchQuery,
  reportSearchHasCompositeDisplayParens,
} from './reportCompositeDisplaySearch';
import {
  isReportDomainScalarAttributeSearch,
  reportFieldAttributeLeaf,
} from './reportFieldFilterKind';
import type { ReportVehicleLabelMaps } from './fetchVehicleFrontDataMaps';
import { resolveNestedEntityValueLoadKind } from './reportNestedEntityValueOptions';
import { REPORT_REFERENCE_LIST_PAGE_SIZE } from './reportReferencePageSize';
import type { ReportFieldDefinition } from '../types/reportApiTypes';

/** Добор страниц, пока подпись композита не наберёт обычный лимит списка. */
const COMPOSITE_DISPLAY_PAREN_SEARCH_MAX_PAGES = 20;

/**
 * Поиск по «Алкозамок»/«ТС», когда в запросе есть скобки подписи.
 * На бэк уходит текст без скобок, список сужается по видимой подписи.
 */
async function fetchCompositeDisplayParenValueOptions(
  ref: string,
  field: ReportFieldDefinition,
  attr: string,
  match: string,
  labelMaps?: ReportVehicleLabelMaps,
): Promise<Values> {
  const backendQuery = reportCompositeDisplayBackendSearchQuery(match);
  const matched: Values = [];
  const seen = new Set<string>();

  for (let page = 0; page < COMPOSITE_DISPLAY_PAREN_SEARCH_MAX_PAGES; page += 1) {
    const records = await fetchReportDomainEntityRecords({
      entityName: ref,
      searchQuery: backendQuery,
      page,
      limit: REPORT_REFERENCE_LIST_PAGE_SIZE,
    });
    const pageValues = filterValuesBySubstring(
      buildDomainListValuesForAttribute(ref, records, attr, labelMaps, field),
      match,
    );
    for (const option of pageValues) {
      const key = String(option.value);
      if (seen.has(key)) continue;
      seen.add(key);
      matched.push(option);
      if (matched.length >= REPORT_REFERENCE_LIST_PAGE_SIZE) return matched;
    }
    if (records.length < REPORT_REFERENCE_LIST_PAGE_SIZE) break;
  }

  return matched;
}

/** Опции «Значение»: только подписи/значения с подстрокой поиска. */
function filterValuesBySubstring(values: Values, searchQuery: string): Values {
  const match = Formatters.removeExtraSpaces(searchQuery ?? '').toLowerCase();
  if (!match) return values;
  return values.filter(
    (option) =>
      String(option.label).toLowerCase().includes(match) ||
      String(option.value).toLowerCase().includes(match),
  );
}

function buildDeviceModeValues(raw: unknown, searchQuery: string): Values {
  if (!Array.isArray(raw)) return [];

  const seen = new Set<string>();
  const values: Values = [];
  for (const item of raw) {
    if (item == null || typeof item !== 'object') continue;
    const option = item as { value?: unknown; label?: unknown; key?: unknown };
    const rawValue = option.value ?? option.key;
    if (rawValue == null || rawValue === '') continue;
    const value = String(rawValue);
    if (seen.has(value)) continue;
    seen.add(value);
    values.push({
      value,
      label: String(option.label ?? rawValue),
    });
  }

  const match = Formatters.removeExtraSpaces(searchQuery ?? '').toLowerCase();
  return match
    ? values.filter((option) => String(option.label).toLowerCase().includes(match))
    : values;
}

/** GET api/v1/front-data/device-mode — полный справочник режимов алкозамка. */
async function fetchDeviceModeOptions(searchQuery: string): Promise<Values> {
  const res = await AlcolocksApi.getDeviceModes();
  if (res.isError || res.data == null) {
    throw new Error(res.message || res.detail || 'report device-mode failed');
  }
  return buildDeviceModeValues(res.data, searchQuery);
}

/**
 * Опции «Значение» для листового поля (referenceEntity === null) — доменный API по типу сущности.
 */
export async function fetchReportNestedEntityValueOptions(
  referenceEntity: string,
  field: ReportFieldDefinition,
  searchQuery: string,
  labelMaps?: ReportVehicleLabelMaps,
): Promise<Values> {
  const ref = (referenceEntity ?? '').trim();
  const attr = (field.fieldName ?? '').trim();
  if (!ref || !attr) return [];

  // «Алкозамок» -> «Режим»: значения только из front-data/device-mode.
  const attrLeaf = attr.includes('.') ? attr.slice(attr.lastIndexOf('.') + 1) : attr;

  // Скаляры композитов (User/ТС/Алкозамок): серверный any.<field>.contains,
  // без композитного searchQuery (any.match / all.match + email / vehicle / …).
  if (isReportDomainScalarAttributeSearch(ref, attr)) {
    const attributeContainsQuery = buildReportDomainAttributeContainsQuery(
      ref,
      attr,
      searchQuery,
    );
    const records = await fetchReportDomainEntityRecords({
      entityName: ref,
      searchQuery: '',
      attributeContainsQuery,
    });
    const values = buildDomainListValuesForAttribute(ref, records, attr, labelMaps, field);
    // fullName («Пользователь»): в списке только ФИО с подстрокой (не login/email).
    if (reportFieldAttributeLeaf(attr) === 'fullname') {
      return filterValuesBySubstring(values, searchQuery);
    }
    return values;
  }

  if (ref === 'MonitoringDevice' && attrLeaf === 'mode') {
    return fetchDeviceModeOptions(searchQuery);
  }

  // «Водитель → Категории ВУ»: front-data/driver-licence-class
  // (и при leaf User/Driver, и по маркеру — не список водителей/пользователей).
  if (isReportDriverLicenceClassAttribute(attr)) {
    return fetchDriverLicenceClassFilterValueOptions(searchQuery);
  }

  // «Тип результата → Результат» (AutoServiceHistory): service-history-event-types,
  // не общие event-types типов событий устройства.
  if (ref === SERVICE_HISTORY_RESULT_REFERENCE_ENTITY) {
    return fetchServiceHistoryResultFilterValueOptions(searchQuery);
  }

  if (shouldUseEventsForFrontTypeListApi(ref, field)) {
    return fetchEventsForFrontFilterValueOptions(field, searchQuery);
  }

  // «Уровень события» -> «Уровень»: values только из event-classes,
  // независимо от отсутствующей/несовпадающей referenceEntity в листовой метадате.
  if (isEventsForFrontLevelAttribute(attr) || ref === 'LevelsForFront') {
    return fetchEventClassesForReport(searchQuery);
  }

  const kind = resolveNestedEntityValueLoadKind(field, ref);

  if (kind !== 'domainList') {
    return [];
  }

  const match = Formatters.removeExtraSpaces(searchQuery ?? '');
  const branchId = appStore.getState().selectedBranchState?.id;
  const pageSize = REPORT_REFERENCE_LIST_PAGE_SIZE;
  const branchFilter = branchId != null ? { branchId } : {};

  // DeviceEvent / Vehicle / User / MonitoringDevice — page=0&size=25 + поиск по подстроке.
  if (isReportDomainListEntityName(ref) || ref === 'Driver') {
    // Скобки есть только в клиентской подписи «Алкозамок»/«ТС»; match бэка их не содержит.
    if (
      match &&
      isReportCompositeDisplayField(ref, field) &&
      reportSearchHasCompositeDisplayParens(match)
    ) {
      return fetchCompositeDisplayParenValueOptions(ref, field, attr, match, labelMaps);
    }
    const records = await fetchReportDomainEntityRecords({
      entityName: ref,
      searchQuery: match,
    });
    return buildDomainListValuesForAttribute(ref, records, attr, labelMaps, field);
  }

  switch (ref) {
    case 'BranchOffice': {
      const offices = await fetchBranchOfficesForReport(match);
      return buildDomainListValuesForAttribute(ref, offices, attr, labelMaps, field);
    }
    case 'DeviceAction': {
      const actions = await fetchDeviceActionsForReport(match);
      return buildDomainListValuesForAttribute(ref, actions, attr, labelMaps, field);
    }
    case 'VehicleBind': {
      const binds = await fetchVehicleDriverAllotmentsForReportFilter(match);
      return buildDomainListValuesForAttribute(ref, binds, attr, labelMaps, field);
    }
    case 'AutoServiceHistory': {
      const history = await fetchAllReportReferencePages<IDeviceAction>(
        (page) =>
          EventsApi.getHistoryList({
            page,
            limit: pageSize,
            searchQuery: match,
            filterOptions: branchFilter,
          }),
        pageSize,
      );
      return buildDomainListValuesForAttribute(ref, history, attr, labelMaps, field);
    }
    case 'EventsForFront': {
      if (isEntityIdAttribute(attr)) {
        const types = await fetchEventTypesForReport(match);
        return buildDomainListValuesForAttribute(ref, types, attr, labelMaps, field);
      }
      return fetchEventsForFrontFilterValueOptions(field, match);
    }
    default:
      return [];
  }
}

export const fetchReportNestedEntitySearchOptions = fetchReportNestedEntityValueOptions;
