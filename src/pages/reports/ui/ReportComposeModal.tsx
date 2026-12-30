import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import { Box } from '@mui/material';

import { appendNewlyDiscoveredReportTableDefaults } from '@pages/reports/lib/appendNewlyDiscoveredReportTableDefaults';
import { REPORT_QUERY_TRANSPORT_ERROR, executeReportQuery } from '@pages/reports/api/reportsApi';
import { resetReportsTableStorageForForm } from '@pages/reports/lib/resetReportsTablePaginationStorage';
import {
  buildGroupableColumnOptions,
  buildComposeGroupParams,
  buildComposeHavingConnects,
  buildComposeHavingParams,
  ensureComposeGroupRowDateTimeFormats,
  finalizeReportQueryBodyForGroupBy,
  parseComposeGroupRowsFromGroupBy,
  reportComposeUiKeysMatchDateTimeField,
} from '@pages/reports/lib/buildReportGroupParam';
import {
  buildComposeSortParams,
  buildReportGridSortModelFromSortParams,
  parseComposeSortRowsFromSortParams,
} from '@pages/reports/lib/buildReportSortParam';
import { buildReportQueryRequest } from '@pages/reports/lib/buildReportQueryRequest';
import {
  buildDefaultSelectedReportTableFieldOptions,
  buildRootReportTableFieldOptions,
  collectReferenceEntitiesFromMetadata,
  findReportTableFieldDefinition,
  mergeAllReportTableFieldOptions,
  reportMetadataHasDefaultSelectedFlags,
} from '@pages/reports/lib/buildReportTableFieldOptions';
import {
  expandCompositeFieldPath,
  isReportCompositeFieldPath,
  normalizeCompositeTableFieldSelection,
} from '@pages/reports/lib/reportEntityCompositeFields';
import {
  buildReportTableFieldDisplayOptions,
  buildRestoredTableFieldDateTimeFormatByPath,
  buildRestoredTableFieldDisplayParamByPath,
  encodeReportIdentifierDisplayParam,
  encodeReportTableFieldFunctionParam,
  parseReportTableFieldDisplayParam,
} from '@pages/reports/lib/reportTableFieldDisplayParam';
import {
  isReportIdentifierFieldPath,
  orderReportCompositionFieldsByIdentifier,
} from '@pages/reports/lib/reportTableFieldIdentifier';
import {
  normalizeDuplicateColumnKeys,
  stripDuplicateColumnSuffix,
} from '@pages/reports/lib/reportColumnDuplicate';
import {
  applyReportTableFieldPresetAvailable,
  applyReportTableFieldPresetDefaults,
} from '@pages/reports/lib/reportTableFieldPresets';
import {
  buildReportColumnHeaderLabelsFromComposeFields,
  isValidReportColumnHeaderLabel,
} from '@pages/reports/lib/reportSelectedFieldAliases';
import {
  buildReportHiddenColumnKeys,
  omitHiddenUngroupedSelectedFields,
} from '@pages/reports/lib/reportColumnVisibility';
import { areReportComposeFiltersComplete } from '@pages/reports/lib/reportOutputRow';
import { restoreReportComposeTableFieldsFromQuery } from '@pages/reports/lib/restoreReportComposeTableFields';
import {
  type ReportsComposeSnapshot,
  captureReportsComposeSnapshot,
  restoreReportsComposeSnapshot,
} from '@pages/reports/lib/reportsComposeSnapshot';
import { reportGenerationStore } from '@pages/reports/model/reportGenerationStore';
import { getPrimaryReportOutputRow, reportsStore } from '@pages/reports/model/reportsStore';
import { CHART_REPORT_PAGE_SIZE } from '@pages/reports/types/chartSpec';
import type {
  ReportLogicOperator,
  ReportOutputRow,
  ReportQueryRequest,
} from '@pages/reports/types/reportApiTypes';
import { normalizeReportViewMode } from '@pages/reports/types/reportApiTypes';
import { Button } from '@shared/ui/button';
import { Popup } from '@shared/ui/popup';
import popupStyles from '@shared/ui/popup/Popup.module.scss';
import { appStore } from '@shared/model/app_store/AppStore';
import type { Values } from '@shared/ui/search_multiple_select';

import type { ReportComposeGroupRow } from '@pages/reports/types/reportComposeGroup';
import type { ReportComposeSortRow } from '@pages/reports/types/reportComposeSort';

import { ReportComposeForm } from './ReportComposeForm';
import composeStyles from './ReportComposeModal.module.scss';
import {
  // ReportComposeBranchSelect, // временно скрыт в футере «Создать новый отчёт»
  reportComposeBranchValuesToIds,
} from './ReportComposeBranchSelect';
import { ReportComposeGroupSection } from './ReportComposeGroupSection';
import {
  ReportComposeHavingSection,
  reportComposeGroupRowHasHavingAggregation,
} from './ReportComposeHavingSection';
import { ReportComposeSection } from './ReportComposeSection';
import { ReportComposeSortSection } from './ReportComposeSortSection';
import { ReportTableFieldsTransfer } from './ReportTableFieldsTransfer';

export type ReportComposeModalMode = 'create' | 'edit';

type ReportComposeModalProps = {
  open: boolean;
  mode?: ReportComposeModalMode;
  onClose: () => void;
  onReportFormed?: () => void;
};

function valuesFingerprint(values: Values | undefined): string[] {
  return (values ?? []).map((item) => String(item?.value ?? ''));
}

/** Снимок UI модалки для dirty-check в режиме edit (кнопка «Сформировать»). */
function buildReportComposeEditFingerprint(parts: {
  entityName: string | null | undefined;
  tableFields: Values;
  displayParams: Record<string, string>;
  dateTimeFormats: Record<string, string>;
  hiddenByPath: Record<string, boolean>;
  sortRows: ReportComposeSortRow[];
  groupRows: ReportComposeGroupRow[];
  havingLogic: ReportLogicOperator;
  branches: Values;
  logicOperator: ReportLogicOperator;
  outputRows: ReportOutputRow[];
}): string {
  const filterSig = parts.outputRows.map((row) => ({
    id: row.id,
    selectedOutputFields: valuesFingerprint(row.selectedOutputFields),
    filterSelections: Object.fromEntries(
      Object.entries(row.filterSelections ?? {}).map(([key, vals]) => [
        key,
        valuesFingerprint(vals),
      ]),
    ),
    nested: Object.fromEntries(
      Object.entries(row.nestedEntityFilterByField ?? {}).map(([key, state]) => [
        key,
        {
          path: state.path ?? [],
          values: valuesFingerprint(state.values),
        },
      ]),
    ),
  }));
  return JSON.stringify({
    entityName: parts.entityName ?? '',
    tableFields: parts.tableFields.map((item) => ({
      value: String(item.value ?? ''),
      label: String(item.label ?? '').trim(),
    })),
    displayParams: parts.displayParams,
    dateTimeFormats: parts.dateTimeFormats,
    hiddenByPath: parts.hiddenByPath,
    sortRows: parts.sortRows.map((row) => ({
      columnKey: row.columnKey.trim(),
      direction: row.direction,
    })),
    groupRows: parts.groupRows.map((row) => ({
      columnKey: row.columnKey.trim(),
      operator: row.operator,
      havingAggregation: row.havingAggregation,
      havingMode: row.havingMode,
      topN: row.topN,
      values: valuesFingerprint(row.values),
      autoAggregateRemainingFields: row.autoAggregateRemainingFields === true,
      dateTimeFormat: (row.dateTimeFormat ?? '').trim(),
    })),
    havingLogic: parts.havingLogic,
    branches: valuesFingerprint(parts.branches),
    logicOperator: parts.logicOperator,
    filterSig,
  });
}

export function ReportComposeModal({
  open,
  mode = 'create',
  onClose,
  onReportFormed,
}: ReportComposeModalProps) {
  const { t } = useTranslation();
  const snapshotRef = useRef<ReportsComposeSnapshot | null>(null);
  const confirmedRef = useRef(false);
  const savedReportIdRef = useRef<number | undefined>(undefined);
  const savedReportEntityNameRef = useRef<string | undefined>(undefined);
  const savedDashboardIdRef = useRef<string | undefined>(undefined);

  const isGenerating = reportGenerationStore((s) => s.isGenerating);
  const hasFormedReport = reportGenerationStore((s) => Boolean(s.lastResult));
  const editColumnHeaderLabels = reportGenerationStore(
    (s) => s.queryContext?.columnHeaderLabels,
  );
  const savedReportName = reportGenerationStore(
    (s) => s.queryContext?.savedReportName?.trim() || '',
  );
  const metadata = reportsStore((s) => s.metadata);
  const metadataLoading = reportsStore((s) => s.metadataLoading);
  const selectedEntityName = reportsStore((s) => s.selectedEntityName);
  const entities = reportsStore((s) => s.entities);
  const outputRows = reportsStore((s) => s.outputRows);
  const logicOperator = reportsStore((s) => s.logicOperator);
  const reportTableFieldsMetadataByRowId = reportsStore((s) => s.reportTableFieldsMetadataByRowId);
  const referenceEntityMetadataByName = reportsStore((s) => s.referenceEntityMetadataByName);
  const tableFieldDisplayParamByPath = reportsStore((s) => s.tableFieldDisplayParamByPath);
  const setTableFieldDisplayParam = reportsStore((s) => s.setTableFieldDisplayParam);
  const setTableFieldDisplayParamByPath = reportsStore((s) => s.setTableFieldDisplayParamByPath);
  const tableFieldDateTimeFormatByPath = reportsStore((s) => s.tableFieldDateTimeFormatByPath);
  const setTableFieldDateTimeFormat = reportsStore((s) => s.setTableFieldDateTimeFormat);
  const setTableFieldDateTimeFormatByPath = reportsStore((s) => s.setTableFieldDateTimeFormatByPath);
  const tableFieldHiddenByPath = reportsStore((s) => s.tableFieldHiddenByPath);
  const setTableFieldHidden = reportsStore((s) => s.setTableFieldHidden);
  const setTableFieldHiddenByPath = reportsStore((s) => s.setTableFieldHiddenByPath);
  const referenceEntityMetadataLoadingByName = reportsStore(
    (s) => s.referenceEntityMetadataLoadingByName,
  );
  const authId = appStore((s) => s.authId);
  const isSuperAdmin = Number(authId) === 1;

  const [tableFieldsSelection, setTableFieldsSelection] = useState<Values>([]);
  const [composeSortRows, setComposeSortRows] = useState<ReportComposeSortRow[]>([]);
  const [composeGroupRows, setComposeGroupRows] = useState<ReportComposeGroupRow[]>([]);
  const [composeHavingLogicOperator, setComposeHavingLogicOperator] =
    useState<ReportLogicOperator>('and');
  const [selectedBranchOffices, setSelectedBranchOffices] = useState<Values>([]);
  const prevComposeEntityRef = useRef<string | null>(null);
  const entityChangedDuringEditRef = useRef(false);
  /** Уже учтённые defaultSelected-пути — чтобы при подгрузке nested дозаполнить состав. */
  const knownDefaultTableFieldKeysRef = useRef<Set<string>>(new Set());
  /** Baseline UI при открытии edit — «Сформировать» неактивна, пока снимок совпадает. */
  const editBaselineFingerprintRef = useRef<string | null>(null);
  const editBaselineCapturedRef = useRef(false);
  const [editBaselineVersion, setEditBaselineVersion] = useState(0);
  /** Есть ошибка валидации названия колонки при переименовании — блокируем «Сформировать». */
  const [renameHeaderError, setRenameHeaderError] = useState(false);
  // Сброс ошибки переименования при каждом открытии модалки — иначе кнопка
  // «Сформировать» могла остаться неактивной после переоткрытия.
  useEffect(() => {
    if (open) setRenameHeaderError(false);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    confirmedRef.current = false;
    entityChangedDuringEditRef.current = false;
    snapshotRef.current = captureReportsComposeSnapshot();
    const savedReportContext = reportGenerationStore.getState().queryContext;
    savedReportIdRef.current = mode === 'edit' ? savedReportContext?.savedReportId : undefined;
    savedReportEntityNameRef.current =
      mode === 'edit'
        ? savedReportContext?.savedReportEntityName ?? savedReportContext?.entityName
        : undefined;
    savedDashboardIdRef.current =
      mode === 'edit' ? savedReportContext?.savedDashboardId : undefined;
    if (mode === 'edit') {
      // До фиксации baseline кнопка неактивна (isEditPristine при null).
      editBaselineFingerprintRef.current = null;
      editBaselineCapturedRef.current = false;
      setEditBaselineVersion((v) => v + 1);
    } else {
      editBaselineFingerprintRef.current = null;
      editBaselineCapturedRef.current = false;
    }

    if (mode === 'create') {
      // Чтобы «Создать новый отчёт» открывался без черновых полей текущего отчёта.
      // При «Отмена» снимок будет восстановлен (handleClose).
      prevComposeEntityRef.current = null;
      knownDefaultTableFieldKeysRef.current = new Set();
      reportsStore.getState().setSelectedEntityName(null);
      reportsStore.getState().resetFilters();
      reportsStore.getState().setTableFieldDisplayParamByPath({});
      reportsStore.getState().setTableFieldDateTimeFormatByPath({});
      setTableFieldsSelection([]);
      setComposeSortRows([]);
      setComposeGroupRows([]);
      setComposeHavingLogicOperator('and');
      setSelectedBranchOffices([]);
      return;
    }

    const queryContext = reportGenerationStore.getState().queryContext;
    const queryBody = queryContext?.body;
    const primaryRow = getPrimaryReportOutputRow();
    // Снимок состава (порядок + подписи клонов) важнее expand'нутых selectedFields.
    const fromComposeSnapshot =
      queryContext?.composeTableFields?.length
        ? queryContext.composeTableFields.map((item) => ({
            value: item.value,
            label: item.label,
          }))
        : [];
    // Источник истины при edit — selectedFields сформированного отчёта, не дефолтный состав.
    const fromQuery = restoreReportComposeTableFieldsFromQuery(
      queryBody?.selectedFields,
      queryContext?.columnHeaderLabels,
    );
    const fromStore =
      primaryRow.reportTableFields.length > 0 ? [...primaryRow.reportTableFields] : [];
    // Нормализация: повторные вхождения поля — «field#N», иначе дубли React-ключей
    // и общий дисплей-параметр у дублей. Порядок строк сохраняем КАК В СФОРМИРОВАННОМ
    // отчёте (без принудительного переноса идентификатора наверх при редактировании).
    const tableFields = normalizeDuplicateColumnKeys(
      fromComposeSnapshot.length > 0
        ? fromComposeSnapshot
        : fromQuery.length > 0
          ? fromQuery
          : fromStore,
    );

    const savedBranchOffices = queryContext?.branchOffices;
    const savedBranchIds = queryContext?.branchIds;
    setTableFieldsSelection(tableFields);
    // Держим store в синхроне — иначе sync-эффект / повторное открытие видят пустой состав.
    const { setOutputRowReportTableFields, outputRows: rows } = reportsStore.getState();
    if (tableFields.length) {
      for (const row of rows) {
        setOutputRowReportTableFields(row.id, tableFields);
      }
    }
    setSelectedBranchOffices(
      savedBranchOffices?.length
        ? [...savedBranchOffices]
        : savedBranchIds?.length
          ? savedBranchIds.map((id) => ({ value: id, label: String(id) }))
          : [],
    );
    // Сортировка: сначала live store, иначе снимок из queryContext (store мог сброситься гридом).
    const savedSort =
      reportGenerationStore.getState().sort.length > 0
        ? reportGenerationStore.getState().sort
        : (queryContext?.sort ?? []);
    setComposeSortRows(
      parseComposeSortRowsFromSortParams(savedSort, tableFields, queryBody?.selectedFields),
    );
    // Точный UI-снимок (оператор/значение having, флаг авто-агрегации) важнее
    // реконструкции из body.having: для endsWith aggregation в POST может отсутствовать.
    const savedGroupRows = queryContext?.composeGroupRows;
    if (savedGroupRows?.length) {
      setComposeGroupRows(
        savedGroupRows.map((row) => ({
          ...row,
          values: Array.isArray(row.values) ? [...row.values] : [],
          dateTimeFormat: row.dateTimeFormat ?? '',
        })),
      );
      setComposeHavingLogicOperator(queryContext?.composeHavingLogic === 'or' ? 'or' : 'and');
    } else {
      setComposeGroupRows(
        parseComposeGroupRowsFromGroupBy(
          queryBody?.groupBy,
          tableFields,
          queryBody?.having,
          queryContext?.groupByColumnKeys,
          queryBody?.selectedFields,
        ),
      );
      setComposeHavingLogicOperator(
        queryBody?.havingConnects?.[0]?.logicOperator === 'or' ? 'or' : 'and',
      );
    }
    // Агрегации — по реальным UI-ключам состава (snapshot/порядок), не occurrence→#N.
    const composeKeys = tableFields.map((field) => String(field.value));
    const restoredDisplay = buildRestoredTableFieldDisplayParamByPath(
      composeKeys,
      queryBody?.selectedFields,
    );
    // Идентификатор: из body.aggregation; если нет — дефолт count.
    const identifierCount = encodeReportIdentifierDisplayParam();
    for (const field of tableFields) {
      const key = String(field.value);
      if (isReportIdentifierFieldPath(key) && !restoredDisplay[key]) {
        restoredDisplay[key] = identifierCount;
      }
    }
    reportsStore.getState().setTableFieldDisplayParamByPath(restoredDisplay);
    reportsStore.getState().setTableFieldDateTimeFormatByPath(
      buildRestoredTableFieldDateTimeFormatByPath(composeKeys, queryBody?.selectedFields),
    );
    const restoredHidden: Record<string, boolean> = {};
    for (const key of queryContext?.hiddenColumnKeys ?? []) {
      if (key) restoredHidden[key] = true;
    }
    reportsStore.getState().setTableFieldHiddenByPath(restoredHidden);
  }, [open, mode]);

  const handleClose = useCallback(() => {
    if (!confirmedRef.current && snapshotRef.current) {
      restoreReportsComposeSnapshot(snapshotRef.current);
    }
    snapshotRef.current = null;
    onClose();
  }, [onClose]);

  const nestedReferenceMetadataCacheKey = useMemo(() => {
    if (!metadata) return '';
    return collectReferenceEntitiesFromMetadata(metadata)
      .map((ref) => {
        const nested = referenceEntityMetadataByName[ref];
        const loading = referenceEntityMetadataLoadingByName[ref];
        return `${ref}:${loading ? 'loading' : (nested?.fields?.length ?? 0)}`;
      })
      .join('|');
  }, [metadata, referenceEntityMetadataByName, referenceEntityMetadataLoadingByName]);

  const tableFieldsDialogOptions = useMemo((): Values => {
    if (!metadata) return [];
    const fieldMap = new Map(metadata.fields.map((f) => [f.fieldName, f]));
    const activeRows = outputRows.filter((row) => row.selectedOutputFields.length > 0);
    const fullOptions = mergeAllReportTableFieldOptions(
      metadata,
      activeRows,
      fieldMap,
      reportTableFieldsMetadataByRowId,
      referenceEntityMetadataByName,
      entities,
      t,
    );
    // ТЗ: все selectable из metadata (корень + вложенные); пресет — только без defaultSelected.
    if (reportMetadataHasDefaultSelectedFlags(metadata, referenceEntityMetadataByName)) {
      return fullOptions;
    }
    return applyReportTableFieldPresetAvailable(metadata.entityName, fullOptions);
  }, [
    metadata,
    outputRows,
    reportTableFieldsMetadataByRowId,
    referenceEntityMetadataByName,
    entities,
    nestedReferenceMetadataCacheKey,
    t,
  ]);

  const tableFieldsInitialSelection = useMemo((): Values => {
    const primaryRow = getPrimaryReportOutputRow();
    return primaryRow.reportTableFields.length > 0 ? primaryRow.reportTableFields : [];
  }, [outputRows, open]);

  const composeEditFingerprint = useMemo(
    () =>
      buildReportComposeEditFingerprint({
        entityName: selectedEntityName,
        tableFields: tableFieldsSelection,
        displayParams: tableFieldDisplayParamByPath,
        dateTimeFormats: tableFieldDateTimeFormatByPath,
        hiddenByPath: tableFieldHiddenByPath,
        sortRows: composeSortRows,
        groupRows: composeGroupRows,
        havingLogic: composeHavingLogicOperator,
        branches: selectedBranchOffices,
        logicOperator,
        outputRows,
      }),
    [
      selectedEntityName,
      tableFieldsSelection,
      tableFieldDisplayParamByPath,
      tableFieldDateTimeFormatByPath,
      tableFieldHiddenByPath,
      composeSortRows,
      composeGroupRows,
      composeHavingLogicOperator,
      selectedBranchOffices,
      logicOperator,
      outputRows,
    ],
  );

  // Pristine только для уже сформированного отчёта (не AI «открыть в редакторе» без result).
  // Пока baseline не зафиксирован — считаем pristine (кнопка выключена).
  const isEditPristine =
    mode === 'edit' &&
    hasFormedReport &&
    (editBaselineFingerprintRef.current == null ||
      composeEditFingerprint === editBaselineFingerprintRef.current);

  // «Сформировать» доступен только при наличии хотя бы одного ВИДИМОГО поля в составе.
  const hasVisibleTableColumns = tableFieldsSelection.some((item) => {
    const key = String(item.value);
    return tableFieldHiddenByPath[key] !== true;
  });

  // Заголовки (алиасы) колонок состава с запрещёнными символами — «Сформировать» недоступно.
  const hasInvalidColumnHeaderLabels = useMemo(
    () =>
      tableFieldsSelection.some((item) => {
        const label = String(item.label ?? '').trim();
        return label !== '' && !isValidReportColumnHeaderLabel(label);
      }),
    [tableFieldsSelection],
  );

  const composeFiltersComplete = useMemo(() => {
    if (!metadata) return true;
    const fieldMap = new Map(metadata.fields.map((f) => [f.fieldName, f]));
    return areReportComposeFiltersComplete(
      outputRows,
      fieldMap,
      reportTableFieldsMetadataByRowId,
      metadata,
      referenceEntityMetadataByName,
      t,
    );
  }, [
    metadata,
    outputRows,
    reportTableFieldsMetadataByRowId,
    referenceEntityMetadataByName,
    t,
  ]);

  const canFormReport = useMemo(
    () =>
      Boolean(selectedEntityName && metadata && !metadataLoading) &&
      hasVisibleTableColumns &&
      composeFiltersComplete &&
      !isEditPristine,
    [
      selectedEntityName,
      metadata,
      metadataLoading,
      hasVisibleTableColumns,
      composeFiltersComplete,
      isEditPristine,
      editBaselineVersion,
    ],
  );

  // После restore + sync/remap — один раз за сессию открытия фиксируем baseline.
  useEffect(() => {
    if (!open || mode !== 'edit') {
      editBaselineFingerprintRef.current = null;
      editBaselineCapturedRef.current = false;
      return;
    }
    if (editBaselineCapturedRef.current) return;

    const timer = window.setTimeout(() => {
      if (editBaselineCapturedRef.current) return;
      editBaselineFingerprintRef.current = composeEditFingerprint;
      editBaselineCapturedRef.current = true;
      setEditBaselineVersion((v) => v + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, mode, composeEditFingerprint]);

  const tableFieldsOptionsKey = useMemo(
    () => tableFieldsDialogOptions.map((o) => String(o.value)).join('\0'),
    [tableFieldsDialogOptions],
  );

  const tableFieldsDialogOptionsRef = useRef(tableFieldsDialogOptions);
  tableFieldsDialogOptionsRef.current = tableFieldsDialogOptions;

  const defaultRootTableFields = useMemo(() => {
    if (!metadata) return [];
    const fieldMap = new Map(metadata.fields.map((f) => [f.fieldName, f]));
    const fullOptions = mergeAllReportTableFieldOptions(
      metadata,
      outputRows,
      fieldMap,
      reportTableFieldsMetadataByRowId,
      referenceEntityMetadataByName,
      entities,
      t,
    );

    // ТЗ: «Текущий состав» = поля с defaultSelected=true (корень + вложенные metadata).
    if (reportMetadataHasDefaultSelectedFlags(metadata, referenceEntityMetadataByName)) {
      return buildDefaultSelectedReportTableFieldOptions(
        metadata,
        outputRows,
        fieldMap,
        reportTableFieldsMetadataByRowId,
        referenceEntityMetadataByName,
        entities,
        t,
      );
    }

    // Fallback без флагов: пресет (bold) → корневые selectable.
    const presetDefaults = applyReportTableFieldPresetDefaults(
      metadata.entityName,
      fullOptions,
    );
    if (presetDefaults.length > 0) return presetDefaults;
    return buildRootReportTableFieldOptions(metadata, outputRows, entities, t);
  }, [
    metadata,
    outputRows,
    entities,
    t,
    referenceEntityMetadataByName,
    reportTableFieldsMetadataByRowId,
  ]);

  const showColumnsSection =
    defaultRootTableFields.length > 0 || tableFieldsDialogOptions.length > 0;

  // Фильтры/группировка/сортировка доступны только при непустом «Текущем составе таблицы».
  const hasComposeTableColumns = tableFieldsSelection.length > 0;

  const sortColumnOptions = useMemo(() => {
    const selected =
      tableFieldsSelection.length > 0
        ? tableFieldsSelection
        : tableFieldsInitialSelection.length > 0
          ? tableFieldsInitialSelection
          : defaultRootTableFields;
    // Клоны («field#N») — отдельные опции со СВОИМ названием («…_1») — их можно
    // выбирать в «Группировка»/«Сортировка». Суффикс «#N» срезается при сборке
    // запроса (resolveComposeColumnApiField / resolveComposeGroupApiFields).
    const seen = new Set<string>();
    const deduped: Values = [];
    for (const item of selected) {
      const key = String(item.value ?? '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }
    return deduped.filter((item) => !isReportIdentifierFieldPath(String(item.value)));
  }, [tableFieldsSelection, tableFieldsInitialSelection, defaultRootTableFields]);

  const groupColumnOptions = useMemo(() => {
    if (!metadata) return [];
    const fieldMap = new Map(metadata.fields.map((f) => [f.fieldName, f]));
    const activeRows = outputRows.filter((row) => row.selectedOutputFields.length > 0);
    const base = buildGroupableColumnOptions(
      sortColumnOptions,
      metadata,
      activeRows,
      fieldMap,
      reportTableFieldsMetadataByRowId,
      referenceEntityMetadataByName,
    );
    // Поля уже выбранной группировки (edit) — с русскими подписями, даже если
    // временно нет в отфильтрованном списке groupable options.
    const byKey = new Map(base.map((o) => [String(o.value), o]));
    for (const row of composeGroupRows) {
      const key = row.columnKey.trim();
      if (!key || byKey.has(key)) continue;
      const fromSort = sortColumnOptions.find((o) => String(o.value) === key);
      // Live-label состава → снимок прошлого формирования → ключ.
      byKey.set(key, {
        value: key,
        label:
          (fromSort?.label != null && String(fromSort.label).trim()) ||
          (editColumnHeaderLabels?.[key] ?? '').trim() ||
          key,
      });
    }
    // Не перезаписываем live-label снимком: карандаш в составе должен сразу
    // отражаться в «Группировке» / having.
    return Array.from(byKey.values());
  }, [
    sortColumnOptions,
    metadata,
    outputRows,
    reportTableFieldsMetadataByRowId,
    referenceEntityMetadataByName,
    composeGroupRows,
    editColumnHeaderLabels,
  ]);

  /** Синхронизация «Текущий состав»: defaultSelected из metadata (корень + nested);
   *  при подгрузке вторичной metadata дозаполняем новые дефолты (create).
   *  Смена сущности в create — полный сброс состава под новую metadata. */
  useEffect(() => {
    if (!open) {
      prevComposeEntityRef.current = null;
      knownDefaultTableFieldKeysRef.current = new Set();
      return;
    }

    if (
      mode === 'create' &&
      (reportsStore.getState().selectedEntityName !== selectedEntityName ||
        reportsStore.getState().metadata !== metadata)
    ) {
      return;
    }

    const entityChanged =
      Boolean(selectedEntityName) &&
      prevComposeEntityRef.current != null &&
      prevComposeEntityRef.current !== selectedEntityName;
    if (selectedEntityName) {
      prevComposeEntityRef.current = selectedEntityName;
    }

    // Смена сущности (create или подтверждённая в edit) — как новый отчёт.
    if (entityChanged) {
      setComposeSortRows([]);
      setComposeGroupRows([]);
      setComposeHavingLogicOperator('and');
      const nextDefaults = orderReportCompositionFieldsByIdentifier(
        defaultRootTableFields.length ? [...defaultRootTableFields] : [],
      );
      knownDefaultTableFieldKeysRef.current = new Set(
        nextDefaults.map((item) => String(item.value)),
      );
      setTableFieldsSelection(nextDefaults);
      const identifierCount = encodeReportIdentifierDisplayParam();
      const display: Record<string, string> = {};
      for (const item of nextDefaults) {
        const key = String(item.value);
        if (isReportIdentifierFieldPath(key)) {
          display[key] = identifierCount;
        }
      }
      setTableFieldDisplayParamByPath(display);
      setTableFieldHiddenByPath({});
      return;
    }

    const currentOptions = tableFieldsDialogOptionsRef.current;
    const newlyDiscoveredDefaults = defaultRootTableFields.filter(
      (item) => !knownDefaultTableFieldKeysRef.current.has(String(item.value)),
    );
    for (const item of defaultRootTableFields) {
      knownDefaultTableFieldKeysRef.current.add(String(item.value));
    }

    setTableFieldsSelection((prev) => {
      // На части сущностей options может кратко стать пустым во время перерасчёта metadata.
      if (!currentOptions.length) {
        if (!defaultRootTableFields.length) {
          return mode === 'edit' ? prev : [];
        }
        return prev;
      }
      const optionByKey = new Map(
        [...defaultRootTableFields, ...currentOptions].map((o) => [String(o.value), o]),
      );
      // Пустой состав: после смены сущности / create — дефолты; при первом открытии edit
      // состав уже восстановлен в useLayoutEffect (prev не пуст).
      if (prev.length === 0) {
        return defaultRootTableFields.length ? [...defaultRootTableFields] : prev;
      }

      // create: только поля текущей сущности; edit — сохраняем пути, пока грузится nested.
      // Клоны («field#N») сохраняем, если в options есть их БАЗОВОЕ поле, — иначе
      // дубли «Текущего состава» исчезают при пересчёте эффекта (загрузка nested).
      const source =
        mode === 'create'
          ? prev.filter((p) => {
              const key = String(p.value);
              return optionByKey.has(key) || optionByKey.has(stripDuplicateColumnSuffix(key));
            })
          : prev;
      if (mode === 'create' && source.length === 0 && defaultRootTableFields.length) {
        return [...defaultRootTableFields];
      }

      const remapped = source.map((p) => {
        const key = String(p.value);
        const opt = optionByKey.get(key);
        const prevLabel = (p.label ?? '').trim();
        const optLabel = (opt?.label ?? '').trim();
        // Алиас с «карандаша» не затираем и не дописываем «Сущность ->».
        const keepCustomAlias =
          Boolean(prevLabel) && prevLabel !== key && prevLabel !== optLabel;
        const label = keepCustomAlias ? prevLabel : optLabel || prevLabel || key;
        return { value: key, label };
      });

      const withDiscoveredDefaults = appendNewlyDiscoveredReportTableDefaults(
        remapped,
        newlyDiscoveredDefaults,
        mode,
        entityChangedDuringEditRef.current,
      );

      const deduped = Array.from(
        new Map(withDiscoveredDefaults.map((item) => [String(item.value), item])).values(),
      );
      const normalized = normalizeCompositeTableFieldSelection(deduped, currentOptions);
      const unchanged =
        normalized.length === prev.length &&
        normalized.every(
          (item, index) =>
            item.value === prev[index]?.value && item.label === prev[index]?.label,
        );
      return unchanged ? prev : normalized;
    });
  }, [
    open,
    mode,
    selectedEntityName,
    tableFieldsOptionsKey,
    defaultRootTableFields,
    setTableFieldDisplayParamByPath,
    setTableFieldHiddenByPath,
  ]);

  const loadAllReferenceEntityMetadataForReport = reportsStore(
    (s) => s.loadAllReferenceEntityMetadataForReport,
  );

  const ensureTableFieldsMetadataLoaded = useCallback(async () => {
    const { metadata: entityMetadata } = reportsStore.getState();
    if (!entityMetadata) return false;
    await loadAllReferenceEntityMetadataForReport(entityMetadata);
    return true;
  }, [loadAllReferenceEntityMetadataForReport]);

  const resolveComposeTableFieldsSelection = useCallback((): Values => {
    const selectedRaw =
      tableFieldsSelection.length > 0
        ? tableFieldsSelection
        : tableFieldsInitialSelection.length > 0
          ? tableFieldsInitialSelection
          : defaultRootTableFields;
    return Array.from(
      new Map(selectedRaw.map((item) => [String(item.value), item])).values(),
    );
  }, [tableFieldsSelection, tableFieldsInitialSelection, defaultRootTableFields]);

  const buildCurrentReportBody = useCallback((): {
    entityName: string;
    body: ReportQueryRequest;
  } | null => {
    const {
      selectedEntityName: entityName,
      metadata: entityMetadata,
      logicOperator: currentLogicOperator,
      reportTableFieldsMetadataByRowId: tableMetadataByRowId,
      referenceEntityMetadataByName: nestedMetadataByName,
    } = reportsStore.getState();

    if (!entityName) return null;

    const emptyBody: ReportQueryRequest = { selectedFields: [], filters: [] };
    const currentBranchId = Number(appStore.getState().selectedBranchState?.id);
    const body = entityMetadata
      ? buildReportQueryRequest({
          metadata: entityMetadata,
          outputRows: reportsStore.getState().outputRows,
          logicOperator: currentLogicOperator,
          reportTableFieldsMetadataByRowId: tableMetadataByRowId,
          referenceEntityMetadataByName: nestedMetadataByName,
          tableFieldDisplayParamByPath: reportsStore.getState().tableFieldDisplayParamByPath,
          fallbackReportTableFields: resolveComposeTableFieldsSelection(),
          branchId: Number.isFinite(currentBranchId) ? currentBranchId : null,
        })
      : emptyBody;

    return { entityName, body };
  }, [resolveComposeTableFieldsSelection]);

  const saveTableFieldsSelectionToStore = useCallback(() => {
    const selected = resolveComposeTableFieldsSelection();
    if (!selected.length) return;
    const { setOutputRowReportTableFields: setTableFields, outputRows } = reportsStore.getState();
    for (const row of outputRows) {
      setTableFields(row.id, selected);
    }
  }, [resolveComposeTableFieldsSelection]);

  const getTableFieldDisplayOptions = useCallback(
    (fieldPath: string): Values => {
      if (!metadata) return [];
      const fieldMap = new Map(metadata.fields.map((f) => [f.fieldName, f]));
      const paths = isReportCompositeFieldPath(fieldPath)
        ? expandCompositeFieldPath(fieldPath)
        : [fieldPath];
      const rawPath = paths.find((p) => !isReportCompositeFieldPath(p)) ?? fieldPath;
      // Дубли «field#N» — опции агрегаций берём по базовому fieldPath.
      const lookupPath = stripDuplicateColumnSuffix(rawPath);
      const fieldDef = findReportTableFieldDefinition(
        lookupPath,
        metadata,
        outputRows,
        fieldMap,
        reportTableFieldsMetadataByRowId,
        referenceEntityMetadataByName,
      );
      return buildReportTableFieldDisplayOptions(fieldDef, lookupPath);
    },
    [metadata, outputRows, reportTableFieldsMetadataByRowId, referenceEntityMetadataByName],
  );

  const handleTableFieldDisplayParamChange = useCallback(
    (fieldPath: string, encoded: string) => {
      // Идентификатор (в т.ч. «Сущность -> Идентификатор») — выбор из списка бэка.
      if (isReportIdentifierFieldPath(fieldPath) && !encoded.trim()) {
        setTableFieldDisplayParam(fieldPath, encodeReportIdentifierDisplayParam());
        return;
      }
      setTableFieldDisplayParam(fieldPath, encoded);
    },
    [setTableFieldDisplayParam],
  );

  const handleGroupDateTimeFormatChange = useCallback(
    (columnKey: string, format: string) => {
      const nextCode = format.trim();
      const composeKeys = tableFieldsSelection.map((item) => String(item.value));
      for (const key of composeKeys) {
        if (reportComposeUiKeysMatchDateTimeField(key, columnKey)) {
          setTableFieldDateTimeFormat(key, nextCode);
        }
      }
    },
    [tableFieldsSelection, setTableFieldDateTimeFormat],
  );

  const handleTableFieldsSelectionChange = useCallback(
    (next: Values) => {
      // Порядок сохраняем как в UI (без принудительного pin идентификаторов наверх —
      // строки-идентификаторы перемещаются как все остальные).
      const selection = next;
      setTableFieldsSelection(selection);

      const prevHidden = reportsStore.getState().tableFieldHiddenByPath;
      // Точные ключи (включая дубли «field#N») — для видимости каждой строки.
      const allowedExact = new Set(selection.map((item) => String(item.value)));
      // Базовые fieldPath (без суффикса дубля) — для группировки/сортировки/фильтров.
      const allowed = new Set(
        selection.map((item) => stripDuplicateColumnSuffix(String(item.value))),
      );
      const hidden: Record<string, boolean> = {};
      for (const key of allowedExact) {
        // Новый Идентификатор — видимый (hidden не задаём); count ставит effect ниже.
        if (prevHidden[key] !== undefined) {
          hidden[key] = prevHidden[key]!;
        }
      }
      setTableFieldHiddenByPath(hidden);

      // Группировка только по полям «Текущего состава» — ушедшие колонки снимаем.
      // Сравнение по БАЗОВОМУ пути (без суффикса дубля): клон «field#N» остаётся
      // валидным, пока его базовое поле в составе (иначе группировка по клону
      // слетает при любом изменении состава).
      setComposeGroupRows((prev) => {
        const nextGroups = prev.filter((row) =>
          allowed.has(stripDuplicateColumnSuffix(row.columnKey.trim())),
        );
        return nextGroups.length === prev.length ? prev : nextGroups;
      });
      // Сортировка — по тому же правилу.
      setComposeSortRows((prev) => {
        const nextSort = prev.filter((row) =>
          allowed.has(stripDuplicateColumnSuffix(row.columnKey.trim())),
        );
        return nextSort.length === prev.length ? prev : nextSort;
      });
      // Фильтры («Поле результата») — только по полям «Текущего состава»: ушедшие колонки снимаем.
      const store = reportsStore.getState();
      const currentRows = store.outputRows;
      const keptRows = currentRows.filter((row) => {
        const key = row.selectedOutputFields[0] ? String(row.selectedOutputFields[0].value) : '';
        return !key || allowed.has(stripDuplicateColumnSuffix(key));
      });
      if (keptRows.length !== currentRows.length) {
        for (const row of currentRows) {
          if (!keptRows.some((kept) => kept.id === row.id)) {
            store.removeOutputRow(row.id);
          }
        }
      }

      // Live-label из состава → выбранное «Поле результата» (тот же value, новая подпись).
      const labelByKey = new Map(
        selection.map((item) => [String(item.value), String(item.label ?? '').trim()]),
      );
      for (const row of reportsStore.getState().outputRows) {
        const selected = row.selectedOutputFields[0];
        if (!selected) continue;
        const key = String(selected.value);
        const liveLabel = labelByKey.get(key) ?? '';
        if (!liveLabel || String(selected.label ?? '').trim() === liveLabel) continue;
        reportsStore
          .getState()
          .setOutputRowSelectedFields(row.id, [{ ...selected, label: liveLabel }]);
      }
    },
    [setTableFieldHiddenByPath],
  );

  const handleTableFieldVisibilityChange = useCallback(
    (fieldPath: string, visible: boolean) => {
      setTableFieldHidden(fieldPath, !visible);
    },
    [setTableFieldHidden],
  );

  useEffect(() => {
    const allowed = new Set(tableFieldsSelection.map((item) => String(item.value)));
    const current = reportsStore.getState().tableFieldDisplayParamByPath;
    const identifierCount = encodeReportIdentifierDisplayParam();
    const next: Record<string, string> = {};
    for (const [path, encoded] of Object.entries(current)) {
      if (
        allowed.has(path) ||
        [...allowed].some((key) => path === key || path.startsWith(`${key}.`))
      ) {
        next[path] = encoded;
      }
    }
    let displayChanged = Object.keys(next).length !== Object.keys(current).length;
    for (const key of allowed) {
      if (!isReportIdentifierFieldPath(key)) continue;
      const parsed = parseReportTableFieldDisplayParam(next[key]);
      // Пусто — дефолт count; иначе оставляем выбранное из списка бэка.
      if (!parsed?.code) {
        next[key] = identifierCount;
        displayChanged = true;
      }
    }
    if (displayChanged) {
      setTableFieldDisplayParamByPath(next);
    }

    // dateTimeFormat в «Текущем составе» без UI — только prune снимка (для sync с группировкой).
    const currentFormats = reportsStore.getState().tableFieldDateTimeFormatByPath;
    const nextFormats: Record<string, string> = {};
    for (const [path, code] of Object.entries(currentFormats)) {
      if (allowed.has(path)) nextFormats[path] = code;
    }
    if (Object.keys(nextFormats).length !== Object.keys(currentFormats).length) {
      setTableFieldDateTimeFormatByPath(nextFormats);
    }

    // Ключи вне состава убираем; Идентификатор по умолчанию видимый (как прочие поля).
    const prevHidden = reportsStore.getState().tableFieldHiddenByPath;
    const hidden: Record<string, boolean> = {};
    let hiddenChanged = false;
    for (const key of allowed) {
      if (prevHidden[key] === undefined) continue;
      hidden[key] = prevHidden[key]!;
      if (hidden[key] !== prevHidden[key]) hiddenChanged = true;
    }
    for (const key of Object.keys(prevHidden)) {
      if (!allowed.has(key)) {
        hiddenChanged = true;
        break;
      }
    }
    if (hiddenChanged || Object.keys(hidden).length !== Object.keys(prevHidden).length) {
      setTableFieldHiddenByPath(hidden);
    }
  }, [
    tableFieldsSelection,
    setTableFieldDisplayParamByPath,
    setTableFieldDateTimeFormatByPath,
    setTableFieldHiddenByPath,
  ]);

  const ensureSelectedFieldsInBody = useCallback((body: ReportQueryRequest) => body, []);

  const reportQueryErrorMessage = useCallback(
    (e: unknown) => {
      if (e instanceof Error && e.message === REPORT_QUERY_TRANSPORT_ERROR) {
        return t('reports.queryNetworkError');
      }
      return e instanceof Error ? e.message : t('reports.loadError');
    },
    [t],
  );

  const executeReportLoad = useCallback(async (): Promise<boolean> => {
    saveTableFieldsSelectionToStore();

    const ctx = buildCurrentReportBody();
    if (!ctx) return false;
    const { entityName, body: rawBody } = ctx;
    const body = ensureSelectedFieldsInBody(rawBody);

    const columnLabelByKey = new Map(
      groupColumnOptions.map((option) => [
        String(option.value),
        String(option.label ?? option.value),
      ]),
    );
    const {
      metadata: entityMetadata,
      outputRows: currentOutputRows,
      reportTableFieldsMetadataByRowId: tableMetadataByRowId,
      referenceEntityMetadataByName: nestedMetadataByName,
    } = reportsStore.getState();
    const havingFieldMap = entityMetadata
      ? new Map(entityMetadata.fields.map((field) => [field.fieldName, field]))
      : null;
    const resolveGroupFieldDef = (columnKey: string) => {
      if (!entityMetadata || !havingFieldMap) return null;
      return (
        findReportTableFieldDefinition(
          columnKey,
          entityMetadata,
          currentOutputRows,
          havingFieldMap,
          tableMetadataByRowId,
          nestedMetadataByName,
        ) ?? null
      );
    };
    // Пустой dateTimeFormat в группировке → day (не semantic minute состава без groupBy).
    const groupRowsForQuery = ensureComposeGroupRowDateTimeFormats(
      composeGroupRows,
      resolveGroupFieldDef,
    );
    // groupBy — объекты { fieldName, alias?, dateTimeFormat?, timeZone? } из строк после ensure.
    const groupBy = buildComposeGroupParams(groupRowsForQuery, body.selectedFields);
    const having = buildComposeHavingParams(groupRowsForQuery, columnLabelByKey, resolveGroupFieldDef);
    const havingConnects = having.length
      ? buildComposeHavingConnects(groupRowsForQuery, composeHavingLogicOperator)
      : [];
    // Сортировка — по любому полю из «Текущего состава»; при groupBy — по alias полей.
    const bodyWithGroup = finalizeReportQueryBodyForGroupBy(
      {
        ...body,
        ...(groupBy.length ? { groupBy } : {}),
        ...(having.length ? { having } : {}),
        ...(havingConnects.length ? { havingConnects } : {}),
      },
      groupBy.length && entityMetadata
        ? {
            metadata: entityMetadata,
            outputRows: currentOutputRows,
            fieldMap: new Map(entityMetadata.fields.map((f) => [f.fieldName, f])),
            tableMetadataByRowId: tableMetadataByRowId,
            referenceEntityMetadataByName: nestedMetadataByName,
          }
        : undefined,
      groupRowsForQuery,
    );
    const sortParams = buildComposeSortParams(
      composeSortRows,
      bodyWithGroup.groupBy,
      bodyWithGroup.selectedFields,
      resolveComposeTableFieldsSelection(),
    );
    const { pagination, setQueryContext, setPagination, setSort } =
      reportGenerationStore.getState();
    const branchIds = isSuperAdmin ? reportComposeBranchValuesToIds(selectedBranchOffices) : [];
    reportGenerationStore.getState().start();
    setPagination({ page: 0 });
    // page=0 и sortModel = compose-sort этого отчёта (часто []), иначе remount
    // поднимает стрелку/sort старого отчёта → 409 на чужом поле.
    resetReportsTableStorageForForm(
      pagination.pageSize,
      buildReportGridSortModelFromSortParams(sortParams, bodyWithGroup.selectedFields),
    );

    try {
      // Видимость по точным ключам строк состава (field / field#N) — клон не наследует глаз исходника.
      // compose keys в UI-порядке: иначе при [клон, оригинал] hide path цеплял alias клона.
      const composeSelectionForVisibility = resolveComposeTableFieldsSelection();
      const hiddenColumnKeys = buildReportHiddenColumnKeys(
        reportsStore.getState().tableFieldHiddenByPath,
        bodyWithGroup.selectedFields,
        composeSelectionForVisibility.map((item) => String(item.value ?? '')),
      );
      // Скрытое поле только для фильтра при groupBy → не в selectedFields (иначе 409),
      // условие остаётся в filters; UI-состав/глаз — в composeTableFields + hiddenColumnKeys.
      const queryBody = omitHiddenUngroupedSelectedFields(bodyWithGroup, hiddenColumnKeys);

      const viewMode = normalizeReportViewMode(reportsStore.getState().viewMode);
      const fetchSize =
        viewMode === 'chart' ? CHART_REPORT_PAGE_SIZE : pagination.pageSize;

      // Один POST из модалки. queryContext/sort — только после успеха:
      // иначе ResultsView при ошибке шлёт второй усечённый query без sort и дублирует тост.
      const result = await executeReportQuery(entityName, queryBody, {
        page: 0,
        size: fetchSize,
        sort: sortParams,
        branchIds: branchIds.length ? branchIds : undefined,
      });
      setSort(sortParams);
      // savedReportId оставляем только при «Редактировать»: иначе «Создать новый отчёт»
      // поверх отчёта с дашборда продолжает обновлять исходный сохранённый отчёт.
      const keepDashboardReportContext = mode === 'edit';
      const previousSavedReportId = keepDashboardReportContext
        ? reportGenerationStore.getState().queryContext?.savedReportId ?? savedReportIdRef.current
        : undefined;
      const previousSavedReportEntityName = keepDashboardReportContext
        ? reportGenerationStore.getState().queryContext?.savedReportEntityName ??
          reportGenerationStore.getState().queryContext?.entityName ??
          savedReportEntityNameRef.current
        : undefined;
      const previousSavedReportName = keepDashboardReportContext
        ? reportGenerationStore.getState().queryContext?.savedReportName
        : undefined;
      const columnHeaderLabels = buildReportColumnHeaderLabelsFromComposeFields(
        resolveComposeTableFieldsSelection(),
        queryBody.selectedFields,
      );
      setQueryContext({
        entityName,
        body: queryBody,
        // Подписи как в UI (с пробелами); `_` только в POST alias.
        columnHeaderLabels,
        // Порядок/подписи строк состава (клоны) — для edit после expand selectedFields.
        composeTableFields: resolveComposeTableFieldsSelection().map((item) => ({
          value: item.value,
          label: item.label,
        })),
        hiddenColumnKeys,
        branchIds: branchIds.length ? branchIds : undefined,
        branchOffices: selectedBranchOffices.length ? selectedBranchOffices : undefined,
        sort: sortParams,
        // Точный выбор варианта группировки (оригинал/клон «#N») для edit-restore.
        groupByColumnKeys: groupRowsForQuery
          .map((row) => row.columnKey.trim())
          .filter(Boolean),
        // Полный снимок UI группировки/having — restore «Доп. фильтра к результату».
        composeGroupRows: groupRowsForQuery.map((row) => ({
          ...row,
          values: Array.isArray(row.values) ? [...row.values] : [],
        })),
        composeHavingLogic: composeHavingLogicOperator,
        chartSpec: reportsStore.getState().chartSpec,
        savedReportId: previousSavedReportId,
        savedReportName: previousSavedReportId != null ? previousSavedReportName : undefined,
        savedReportEntityName:
          previousSavedReportId != null ? previousSavedReportEntityName : undefined,
        savedDashboardId:
          keepDashboardReportContext && previousSavedReportId != null
            ? reportGenerationStore.getState().queryContext?.savedDashboardId ??
              savedDashboardIdRef.current
            : undefined,
      });
      reportGenerationStore.getState().completeSuccess(result);
      onReportFormed?.();
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        reportGenerationStore.getState().finishCancelled();
        return false;
      }
      reportGenerationStore.getState().completeError(reportQueryErrorMessage(e));
      return false;
    }
  }, [
    buildCurrentReportBody,
    saveTableFieldsSelectionToStore,
    resolveComposeTableFieldsSelection,
    ensureSelectedFieldsInBody,
    composeSortRows,
    composeGroupRows,
    composeHavingLogicOperator,
    groupColumnOptions,
    onReportFormed,
    reportQueryErrorMessage,
    isSuperAdmin,
    selectedBranchOffices,
    mode,
  ]);

  const handleFormReport = useCallback(async () => {
    if (reportGenerationStore.getState().isGenerating) return;

    await ensureTableFieldsMetadataLoaded();
    saveTableFieldsSelectionToStore();

    const ok = await executeReportLoad();
    if (!ok) {
      // Ошибка бэка / отмена: модалку не закрываем, параметры остаются для правки.
      return;
    }

    confirmedRef.current = true;
    snapshotRef.current = null;
    onClose();
  }, [
    ensureTableFieldsMetadataLoaded,
    saveTableFieldsSelectionToStore,
    executeReportLoad,
    onClose,
  ]);

  useEffect(() => {
    if (!open || !metadata) return;
    void ensureTableFieldsMetadataLoaded();
  }, [open, metadata, outputRows, ensureTableFieldsMetadataLoaded]);

  return (
    <Popup
      isOpen={open}
      headerTitle={
        mode === 'edit'
          ? savedReportName
            ? `${t('reports.composeModalEditTitle')}: ${savedReportName}`
            : t('reports.composeModalEditTitle')
          : t('reports.composeModalTitle')
      }
      toggleModal={handleClose}
      onCloseModal={handleClose}
      closeonClickSpace={false}
      dragResize={{
        defaultWidth: 1580,
        defaultHeight: window.innerHeight - 24,
        minWidth: 720,
        minHeight: 420,
      }}
      styles={{
        size: `${popupStyles.size} ${composeStyles.composeModalSize}`,
        substr: `${popupStyles.substr} ${composeStyles.composeModalPaper}`,
      }}
      body={
        <Box className={composeStyles.composeBody}>
          <div className={composeStyles.composeMainGrid}>
            <ReportComposeForm
              part="entity"
              confirmEntityChange={mode === 'edit'}
              onAfterEntityChange={() => {
                if (mode === 'edit') {
                  entityChangedDuringEditRef.current = true;
                }
                setComposeSortRows([]);
                setComposeGroupRows([]);
                setComposeHavingLogicOperator('and');
                // Не clearResults(): уже сформированный отчёт на экране должен
                // оставаться до нового «Сформировать» / отмены edit (как при create+cancel).
                // pageable.sort / LS sort сбрасываются только при успешном «Сформировать».
              }}
            />
            {showColumnsSection ? (
              <div className={composeStyles.composeColumnsSlot}>
                <ReportComposeSection
                  className={composeStyles.composeColumnsSection}
                  icon={ViewColumnOutlinedIcon}
                  iconTone="violet"
                  title={t('reports.composeSectionColumns')}>
                  <ReportTableFieldsTransfer
                    options={tableFieldsDialogOptions}
                    value={tableFieldsSelection}
                    onChange={handleTableFieldsSelectionChange}
                    displayParamByKey={tableFieldDisplayParamByPath}
                    getDisplayOptions={getTableFieldDisplayOptions}
                    onDisplayParamChange={handleTableFieldDisplayParamChange}
                    hiddenByKey={tableFieldHiddenByPath}
                    onVisibilityChange={handleTableFieldVisibilityChange}
                    onRenameErrorChange={setRenameHeaderError}
                  />
                </ReportComposeSection>
              </div>
            ) : null}
            {hasComposeTableColumns ? (
              <ReportComposeForm
                part="filters"
                filterCompositionFields={tableFieldsSelection}
              />
            ) : null}
            {hasComposeTableColumns && showColumnsSection && groupColumnOptions.length > 0 ? (
              <div className={composeStyles.sortSectionSlot}>
                <ReportComposeGroupSection
                  columnOptions={groupColumnOptions}
                  groupRows={composeGroupRows}
                  onChange={setComposeGroupRows}
                  logicOperator={composeHavingLogicOperator}
                  onLogicOperatorChange={setComposeHavingLogicOperator}
                  entityMetadata={metadata}
                  outputRows={outputRows}
                  tableMetadataByRowId={reportTableFieldsMetadataByRowId}
                  referenceEntityMetadataByName={referenceEntityMetadataByName}
                  columnHeaderLabels={editColumnHeaderLabels}
                  onDateTimeFormatChange={handleGroupDateTimeFormatChange}
                  branchIds={
                    isSuperAdmin
                      ? reportComposeBranchValuesToIds(selectedBranchOffices)
                      : []
                  }
                />
              </div>
            ) : null}
            {hasComposeTableColumns &&
            showColumnsSection &&
            groupColumnOptions.length > 0 &&
            composeGroupRows.some(reportComposeGroupRowHasHavingAggregation) ? (
              <div className={composeStyles.sortSectionSlot}>
                <ReportComposeHavingSection
                  columnOptions={groupColumnOptions}
                  groupRows={composeGroupRows}
                  onChange={setComposeGroupRows}
                  entityMetadata={metadata}
                  outputRows={outputRows}
                  tableMetadataByRowId={reportTableFieldsMetadataByRowId}
                  referenceEntityMetadataByName={referenceEntityMetadataByName}
                  columnHeaderLabels={editColumnHeaderLabels}
                  branchIds={
                    isSuperAdmin
                      ? reportComposeBranchValuesToIds(selectedBranchOffices)
                      : []
                  }
                />
              </div>
            ) : null}
            {hasComposeTableColumns && showColumnsSection && sortColumnOptions.length > 0 ? (
              <div className={composeStyles.sortSectionSlot}>
                <ReportComposeSortSection
                  columnOptions={sortColumnOptions}
                  sortRows={composeSortRows}
                  onChange={setComposeSortRows}
                />
              </div>
            ) : null}
          </div>
        </Box>
      }
      buttons={[
        // Временно скрыто: контрол «Филиалы» в футере compose (вернуть при необходимости).
        // ...(isSuperAdmin
        //   ? [
        //       <ReportComposeBranchSelect
        //         key="branch"
        //         value={selectedBranchOffices}
        //         onChange={setSelectedBranchOffices}
        //       />,
        //     ]
        //   : []),
        <div
          key="actions"
          className={composeStyles.composeFooterButtons}
          onMouseDown={() => {
            // Коммит произвольной строки в «Значение» до click (blur с disabled-кнопки).
            (document.activeElement as HTMLElement | null)?.blur?.();
          }}>
          <Button
            disabled={!canFormReport || hasInvalidColumnHeaderLabels || renameHeaderError || isGenerating}
            onClick={() => void handleFormReport()}>
            {t('reports.formReport')}
          </Button>
          <Button onClick={handleClose}>{t('common.cancel')}</Button>
        </div>,
      ]}
    />
  );
}
