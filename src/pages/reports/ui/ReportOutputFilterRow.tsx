import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { Box, IconButton, Tooltip } from '@mui/material';
import { useTheme } from '@mui/material/styles';

import { operationsToValues } from '@pages/reports/lib/buildReportQueryRequest';
import { stripDuplicateColumnSuffix } from '@pages/reports/lib/reportColumnDuplicate';
import {
  isReportSingleValueFilterOperation,
  resolveReportFilterValueControlMode,
  resolveReportOperationNumberParameter,
} from '@pages/reports/lib/mapReportQueryOperator';
import { getStaticOptionsForControl } from '@pages/reports/lib/extractMetadataFilterOptions';
import {
  isNestedFilterPathReadyForValueInput,
  normalizeNestedFilterPath,
  resolveNestedFilterLeafField,
} from '@pages/reports/lib/reportNestedFilterPath';
import {
  isRootCompositeOutputFilter,
  parseCompositePath,
  resolveReportOutputPrimaryField,
} from '@pages/reports/lib/reportEntityCompositeFields';
import { isReportOutputRowComplete } from '@pages/reports/lib/reportOutputRow';
import {
  reportFilterAutocompleteSlotProps,
  reportFilterControlSx,
  reportFilterModalControlSx,
} from '@pages/reports/lib/reportFilterControlSx';
import { toValuesFromSingleSelect } from '@pages/reports/lib/reportFilterSingleSelectValue';
import { reportOutputOperationKey } from '@pages/reports/lib/reportOutputFilterKeys';
import { reportsStore } from '@pages/reports/model/reportsStore';
import { getToolbarCircleIconButtonSx } from '@shared/lib/toolbarCircleAddButtonSx';
import type {
  ReportEntityMetadata,
  ReportFieldDefinition,
  ReportFilterControlDef,
  ReportNestedEntityFilterState,
  ReportOutputRow,
} from '@pages/reports/types/reportApiTypes';
import type { Values } from '@shared/ui/search_multiple_select';

import { ReportCompositeEntityValueControl } from './ReportCompositeEntityValueControl';
import { ReportFieldFilterControl } from './ReportFieldFilterControl';
import { ReportNestedEntityFilterControl } from './ReportNestedEntityFilterControl';
import { ReportSearchMultipleSelect } from './ReportSearchMultipleSelect';

import composeStyles from './ReportComposeModal.module.scss';
import pageStyles from './Reports.module.scss';

type ReportOutputFilterRowProps = {
  row: ReportOutputRow;
  /** modal — все контролы строки видны сразу (без пошагового раскрытия). */
  variant?: 'inline' | 'modal';
  isPrimaryRow: boolean;
  metadata: ReportEntityMetadata;
  outputFieldOptions: Values;
  fieldMap: Map<string, ReportFieldDefinition>;
  groupControls: ReportFilterControlDef[];
  showAddButton: boolean;
  onRequestAddRow: () => void;
  onRemoveRow?: () => void;
  onOutputFieldChange: (values: Values) => void;
  onFilterChange: (controlId: string, values: Values) => void;
  onNestedFilterChange: (fieldName: string, patch: Partial<ReportNestedEntityFilterState>) => void;
};

export function ReportOutputFilterRow({
  row,
  variant = 'inline',
  isPrimaryRow,
  metadata,
  outputFieldOptions,
  fieldMap,
  groupControls,
  showAddButton,
  onRequestAddRow,
  onRemoveRow,
  onOutputFieldChange,
  onFilterChange,
  onNestedFilterChange,
}: ReportOutputFilterRowProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const addCircleSx = getToolbarCircleIconButtonSx(theme);

  const primaryKey = row.selectedOutputFields[0] ? String(row.selectedOutputFields[0].value) : '';
  // Клон («field#N»): для metadata-резолва срезаем суффикс дубля (UI-ключ остаётся полным).
  const primaryBaseKey = stripDuplicateColumnSuffix(primaryKey);
  const primaryField = primaryBaseKey
    ? resolveReportOutputPrimaryField(primaryBaseKey, fieldMap, metadata, t)
    : null;
  const rootCompositeFilter = isRootCompositeOutputFilter(primaryBaseKey, metadata);
  const rootCompositeParsed = rootCompositeFilter ? parseCompositePath(primaryBaseKey) : null;
  const rootCompositeKind =
    rootCompositeParsed &&
    rootCompositeParsed.kind !== 'Coordinates' &&
    (rootCompositeParsed.kind === 'User' ||
      rootCompositeParsed.kind === 'MonitoringDevice' ||
      rootCompositeParsed.kind === 'Vehicle')
      ? rootCompositeParsed.kind
      : undefined;
  const refEntity = rootCompositeFilter ? null : primaryField?.referenceEntity?.trim();
  const loadReportTableFieldsMetadata = reportsStore((s) => s.loadReportTableFieldsMetadata);
  const tableFieldsMetadata = reportsStore((s) => s.reportTableFieldsMetadataByRowId[row.id] ?? null);
  const tableFieldsMetadataLoading = reportsStore(
    (s) => s.reportTableFieldsMetadataLoadingByRowId[row.id] ?? false,
  );
  const referenceEntityMetadataByName = reportsStore((s) => s.referenceEntityMetadataByName);
  const referenceEntityMetadataLoadingByName = reportsStore(
    (s) => s.referenceEntityMetadataLoadingByName,
  );
  const vehicleLabelMaps = reportsStore((s) => s.vehicleLabelMaps);
  const loadVehicleLabelMaps = reportsStore((s) => s.loadVehicleLabelMaps);

  const nestedState = primaryField ? row.nestedEntityFilterByField[primaryField.fieldName] : undefined;
  const nestedPath = nestedState ? normalizeNestedFilterPath(nestedState) : [];
  const nestedPathKey = nestedPath.join('\0');
  const hasVehicleLabelMaps =
    Object.keys(vehicleLabelMaps.types).length > 0 ||
    Object.keys(vehicleLabelMaps.colors).length > 0;

  useEffect(() => {
    if (!refEntity) return;
    void loadReportTableFieldsMetadata(row.id, refEntity);
    // Смена поля при той же referenceEntity не меняет refEntity — добавляем ключ,
    // чтобы восстановить metadata строки, если кэш всё же был сброшен.
  }, [refEntity, primaryBaseKey, row.id, loadReportTableFieldsMetadata]);

  useEffect(() => {
    const needsVehicleLabels =
      refEntity === 'Vehicle' ||
      primaryBaseKey === 'color' ||
      primaryBaseKey === 'type' ||
      primaryBaseKey.endsWith('.color') ||
      primaryBaseKey.endsWith('.type') ||
      nestedPathKey.includes('color') ||
      nestedPathKey.includes('type') ||
      nestedPathKey.includes('vehicle');
    if (needsVehicleLabels && !hasVehicleLabelMaps) {
      void loadVehicleLabelMaps();
    }
  }, [
    refEntity,
    primaryBaseKey,
    nestedPathKey,
    hasVehicleLabelMaps,
    loadVehicleLabelMaps,
  ]);

  const operationKey = reportOutputOperationKey(row.id);
  const filterOperationCode = useMemo(() => {
    const picked = row.filterSelections[operationKey]?.[0];
    return picked?.value != null && picked.value !== '' ? String(picked.value) : null;
  }, [row.filterSelections, operationKey]);

  /** Операторы — только availableOperations текущего листа metadata. */
  const operationFunctionSource = useMemo(() => {
    if (!primaryField) return null;
    if (refEntity) {
      if (!nestedPath.length) return null;
      return (
        resolveNestedFilterLeafField(
          tableFieldsMetadata,
          nestedPath,
          referenceEntityMetadataByName,
        ) ?? null
      );
    }
    return primaryField;
  }, [primaryField, refEntity, nestedPath, tableFieldsMetadata, referenceEntityMetadataByName]);

  // Операторы — как отдал бэк в availableOperations (ограничение eq/ne/in/notIn делает бэк).
  const operationOptions = useMemo(
    () => operationsToValues(operationFunctionSource?.availableOperations),
    [operationFunctionSource],
  );

  const filterOperationNumberParameter = useMemo(
    () =>
      resolveReportOperationNumberParameter(
        operationFunctionSource?.availableOperations,
        filterOperationCode,
      ),
    [operationFunctionSource, filterOperationCode],
  );

  const filterValueControlMode = useMemo(
    () =>
      resolveReportFilterValueControlMode({
        operationCode: filterOperationCode,
        numberParameter: filterOperationNumberParameter,
      }),
    [filterOperationCode, filterOperationNumberParameter],
  );

  // Смена листа metadata: сбрасываем чужой оператор; код из AI/restore
  // подменяем на опцию с русской подписью из availableOperations.
  useEffect(() => {
    // Пока лист не известен — не трогаем выбор (идут промежуточные metadata).
    if (!operationFunctionSource) return;

    const selectedOp = row.filterSelections[operationKey]?.[0];
    if (!selectedOp) return;

    const match = operationOptions.find(
      (option) => String(option.value) === String(selectedOp.value),
    );
    if (!match) {
      onFilterChange(operationKey, []);
      return;
    }
    if (String(selectedOp.label ?? '') !== String(match.label ?? '')) {
      onFilterChange(operationKey, [match]);
    }
  }, [
    operationFunctionSource,
    operationOptions,
    operationKey,
    row.filterSelections,
    onFilterChange,
  ]);

  // Смена атрибута/path при том же «Поле результата» не чистит filterSelections в store —
  // сбрасываем оператор, иначе остаётся «Содержит» при новом листе без контрола значения.
  const prevFilterLeafKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const leafKey = `${primaryBaseKey}\0${nestedPathKey}`;
    const prev = prevFilterLeafKeyRef.current;
    prevFilterLeafKeyRef.current = leafKey;
    if (prev == null || prev === leafKey) return;
    if ((row.filterSelections[operationKey]?.length ?? 0) === 0) return;
    onFilterChange(operationKey, []);
  }, [primaryBaseKey, nestedPathKey, operationKey, row.filterSelections, onFilterChange]);

  const nestedAttributeReady = Boolean(
    refEntity &&
      isNestedFilterPathReadyForValueInput(
        tableFieldsMetadata,
        nestedPath,
        referenceEntityMetadataByName,
      ),
  );

  const nestedTerminalReady = Boolean(
    nestedAttributeReady && (nestedState?.values?.length ?? 0) > 0,
  );

  const scalarTerminalReady = Boolean(
    primaryField &&
      !refEntity &&
      primaryField.filterable &&
      (row.filterSelections[primaryField.fieldName]?.length ?? 0) > 0,
  );

  const outputControlsReady = Boolean(
    primaryField &&
      (nestedTerminalReady || scalarTerminalReady || (!refEntity && !primaryField.filterable)),
  );

  const selectedOutputSingle = row.selectedOutputFields.slice(0, 1);

  const isModalVariant = variant === 'modal';
  const rowComplete = isReportOutputRowComplete(
    row,
    fieldMap,
    tableFieldsMetadata,
    metadata,
    referenceEntityMetadataByName,
    t,
  );
  const canShowAddButton = showAddButton && rowComplete && !isModalVariant;

  const showOperatorField = isModalVariant
    ? Boolean(primaryField) &&
      operationOptions.length > 0 &&
      (!refEntity || nestedAttributeReady)
    : refEntity
      ? nestedAttributeReady && operationOptions.length > 0
      : outputControlsReady && operationOptions.length > 0;

  // «Значение» справа от «Оператора» — только после выбора оператора
  // (и только если numberParameter / режим допускает контрол значения).
  const showValueAfterOperator =
    filterValueControlMode.showValueControl &&
    (operationOptions.length === 0 || Boolean(filterOperationCode));

  const selectSx = isModalVariant ? reportFilterModalControlSx : reportFilterControlSx;
  const selectCompact = isModalVariant;

  const filterOperationBlock =
    primaryField && showOperatorField ? (
      <ReportSearchMultipleSelect
        // primaryBaseKey: смена «Поля результата» сбрасывает filterSelections в store,
        // но без remount Autocomplete может оставить визуально старый «Содержит»
        // при пустом value — тогда «Значение» справа скрыто (нет filterOperationCode).
        key={`${operationKey}__${primaryBaseKey}__${nestedPath.join('.') || 'none'}`}
        multiple={false}
        compact={selectCompact}
        name={operationKey}
        label={t('reports.filterOperationLabel')}
        values={operationOptions}
        value={row.filterSelections[operationKey] ?? []}
        serverFilter={false}
        isLoading={Boolean(refEntity && tableFieldsMetadataLoading)}
        sx={selectSx}
        slotProps={reportFilterAutocompleteSlotProps}
        overflowTooltip
        setValueStore={(_, value) => {
          const nextOperation = toValuesFromSingleSelect(value);
          const prevOperationCode = filterOperationCode;
          const prevNumberParameter = filterOperationNumberParameter;
          const nextOperationCode =
            nextOperation[0]?.value != null && nextOperation[0].value !== ''
              ? String(nextOperation[0].value)
              : null;
          const nextNumberParameter = resolveReportOperationNumberParameter(
            operationFunctionSource?.availableOperations,
            nextOperationCode,
          );

          onFilterChange(operationKey, nextOperation);

          const operatorCleared = nextOperation.length === 0;
          const prevMode = resolveReportFilterValueControlMode({
            operationCode: prevOperationCode,
            numberParameter: prevNumberParameter,
          });
          const nextMode = resolveReportFilterValueControlMode({
            operationCode: nextOperationCode,
            numberParameter: nextNumberParameter,
          });
          const arityChanged =
            Boolean(prevOperationCode) &&
            (prevMode.maxValues !== nextMode.maxValues ||
              prevMode.isBetween !== nextMode.isBetween ||
              prevMode.showValueControl !== nextMode.showValueControl ||
              prevMode.isSingle !== nextMode.isSingle);
          const switchedToSingleOperator =
            isReportSingleValueFilterOperation(nextOperationCode, nextNumberParameter) &&
            Boolean(prevOperationCode) &&
            !isReportSingleValueFilterOperation(prevOperationCode, prevNumberParameter);

          if ((operatorCleared || switchedToSingleOperator || arityChanged) && primaryField) {
            if (refEntity) {
              onNestedFilterChange(primaryField.fieldName, { values: [] });
            } else if (primaryField.filterable) {
              onFilterChange(primaryField.fieldName, []);
            }
          }
        }}
      />
    ) : null;

  const nestedEntityFilterControl = primaryField && refEntity ? (
    <ReportNestedEntityFilterControl
      compact={selectCompact}
      field={primaryField}
      referenceEntity={refEntity}
      tableFieldsMetadata={tableFieldsMetadata}
      tableFieldsMetadataLoading={tableFieldsMetadataLoading}
      referenceEntityMetadataByName={referenceEntityMetadataByName}
      referenceEntityMetadataLoadingByName={referenceEntityMetadataLoadingByName}
      vehicleLabelMaps={vehicleLabelMaps}
      rootReportEntityName={metadata.entityName}
      state={
        row.nestedEntityFilterByField[primaryField.fieldName] ?? {
          path: [],
          values: [],
        }
      }
      onChange={(patch) => onNestedFilterChange(primaryField.fieldName, patch)}
      filterOperationCode={filterOperationCode}
      filterOperationNumberParameter={filterOperationNumberParameter}
      hideValueControl={!showValueAfterOperator}
      operationSlot={showOperatorField ? filterOperationBlock : null}
      hidePropertySegments={nestedAttributeReady}
    />
  ) : null;

  const scalarValueFilterControl =
    primaryField &&
    !refEntity &&
    primaryField.filterable &&
    showValueAfterOperator ? (
      rootCompositeKind ? (
        <ReportCompositeEntityValueControl
          kind={rootCompositeKind}
          fieldKey={primaryField.fieldName}
          values={row.filterSelections[primaryField.fieldName] ?? []}
          filterOperationCode={filterOperationCode}
          filterOperationNumberParameter={filterOperationNumberParameter}
          compact={selectCompact}
          vehicleLabelMaps={vehicleLabelMaps}
          onChange={(values) => onFilterChange(primaryField.fieldName, values)}
        />
      ) : (
        <ReportFieldFilterControl
          compact={selectCompact}
          field={primaryField}
          metadata={metadata}
          value={row.filterSelections[primaryField.fieldName] ?? []}
          filterOperationCode={filterOperationCode}
          filterOperationNumberParameter={filterOperationNumberParameter}
          onChange={(values) => onFilterChange(primaryField.fieldName, values)}
          vehicleLabelMaps={vehicleLabelMaps}
        />
      )
    ) : null;

  const valueFilterBlock = primaryField ? (
    <>
      {nestedEntityFilterControl}
      {!refEntity ? (
        <>
          {filterOperationBlock}
          {scalarValueFilterControl}
        </>
      ) : null}
    </>
  ) : null;

  const modalFilterControlsBlock = primaryField ? (
    refEntity ? (
      nestedEntityFilterControl
    ) : (
      <>
        {filterOperationBlock}
        {scalarValueFilterControl}
      </>
    )
  ) : null;

  const rowClassName = [
    pageStyles.reportFilterOutputRowInner,
    isModalVariant ? composeStyles.modalFilterRow : '',
  ]
    .filter(Boolean)
    .join(' ');

  const outputFieldControl = (
    <ReportSearchMultipleSelect
      multiple={false}
      compact={selectCompact}
      name={`selectedField_${row.id}`}
      label={t('reports.outputFieldsLabel')}
      values={outputFieldOptions}
      value={selectedOutputSingle}
      serverFilter={false}
      sx={selectSx}
      slotProps={reportFilterAutocompleteSlotProps}
      overflowTooltip
      blockEmptyClear
      setValueStore={(_, value) => onOutputFieldChange(toValuesFromSingleSelect(value))}
    />
  );

  return (
    <div className={rowClassName}>
      {isModalVariant ? (
        <Box className={composeStyles.modalFilterOutputField}>{outputFieldControl}</Box>
      ) : (
        outputFieldControl
      )}

      {isModalVariant ? modalFilterControlsBlock : valueFilterBlock}

      {isPrimaryRow &&
      primaryField &&
      (isModalVariant ? true : outputControlsReady) &&
      groupControls.length > 0
        ? groupControls.map((control) => {
            const staticOptions = getStaticOptionsForControl(control.id, metadata);
            return (
              <ReportSearchMultipleSelect
                key={control.id}
                multiple
                compact={selectCompact}
                name={control.id}
                label={control.label}
                values={staticOptions}
                value={row.filterSelections[control.id] ?? []}
                serverFilter={false}
                sx={selectSx}
                slotProps={reportFilterAutocompleteSlotProps}
                setValueStore={(_, value) => onFilterChange(control.id, value as Values)}
              />
            );
          })
        : null}

      {canShowAddButton || (!isModalVariant && onRemoveRow != null) ? (
        <div className={pageStyles.reportFilterRowActions}>
          {canShowAddButton ? (
            <Tooltip title={t('reports.addOutputRow')}>
              <IconButton
                type="button"
                aria-label={t('reports.addOutputRow')}
                onClick={onRequestAddRow}
                className={pageStyles.reportFilterCircleBtn}
                sx={addCircleSx}>
                <AddIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          ) : null}
          {onRemoveRow ? (
            <Tooltip title={t('reports.removeOutputRow')}>
              <IconButton
                type="button"
                aria-label={t('reports.removeOutputRow')}
                onClick={onRemoveRow}
                className={pageStyles.reportFilterCircleBtn}
                sx={addCircleSx}>
                <CloseIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
