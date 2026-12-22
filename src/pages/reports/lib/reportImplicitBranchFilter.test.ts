import { describe, expect, it, jest } from '@jest/globals';

import type { ReportEntityMetadata, ReportFieldDefinition } from '../types/reportApiTypes';
import {
  appendReportImplicitBranchFilters,
  buildReportImplicitBranchFilters,
  isReportImplicitBranchQueryFilter,
  isReportMetadataFieldVisible,
} from './reportImplicitBranchFilter';

function field(
  fieldName: string,
  extra: Partial<ReportFieldDefinition> = {},
): ReportFieldDefinition {
  return {
    fieldName,
    label: fieldName,
    alias: null,
    type: 'INTEGER',
    filterable: true,
    sortable: false,
    groupable: false,
    selectable: false,
    aggregation: null,
    availableOperations: [
      { code: 'eq', label: 'Равно' },
      { code: 'in', label: 'В списке' },
    ],
    availableFunctions: [],
    ...extra,
  };
}

const metadata: ReportEntityMetadata = {
  entityName: 'DeviceEvent',
  label: 'Отчет о событиях',
  fields: [
    field('timestamp', { type: 'DATETIME', selectable: true, visible: true }),
    field('branch.id', { visible: false }),
    field('branch.name', { type: 'STRING', visible: false, selectable: false }),
  ],
};

describe('reportImplicitBranchFilter', () => {
  it('treats missing visible as shown', () => {
    expect(isReportMetadataFieldVisible(field('timestamp'))).toBe(true);
    expect(isReportMetadataFieldVisible(field('branch.id', { visible: false }))).toBe(false);
  });

  it('builds implicit branch.id filter from current branch', () => {
    expect(buildReportImplicitBranchFilters(metadata, 20)).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [20] },
    ]);
  });

  it('appends implicit filter without touching selectedFields', () => {
    const next = appendReportImplicitBranchFilters(
      {
        selectedFields: [{ fieldName: 'timestamp', label: 'Дата' }],
        filters: [],
      },
      metadata,
      20,
    );
    expect(next.selectedFields).toEqual([{ fieldName: 'timestamp', label: 'Дата' }]);
    expect(next.filters).toEqual([{ fieldName: 'branch.id', operator: 'in', values: [20] }]);
  });

  it('marks implicit branch filter so restore UI can hide it', () => {
    expect(
      isReportImplicitBranchQueryFilter(
        { fieldName: 'branch.id', operator: 'in', values: [20] },
        metadata,
      ),
    ).toBe(true);
    expect(
      isReportImplicitBranchQueryFilter(
        { fieldName: 'timestamp', operator: 'eq', values: ['x'] },
        metadata,
      ),
    ).toBe(false);
  });

  it('maps ENTITY branch field to branch.id', () => {
    const entityMeta: ReportEntityMetadata = {
      entityName: 'User',
      label: 'Пользователи',
      fields: [
        field('assignment.branch', {
          type: 'ENTITY',
          referenceEntity: 'BranchOffice',
          visible: false,
        }),
      ],
    };
    expect(buildReportImplicitBranchFilters(entityMeta, 20)).toEqual([
      { fieldName: 'assignment.branch.id', operator: 'in', values: [20] },
    ]);
  });

  it('reads nested assignment.branch for User/MonitoringDevice/Vehicle reports', () => {
    const root: ReportEntityMetadata = {
      entityName: 'MonitoringDevice',
      label: 'Отчет по алкозамкам',
      fields: [
        field('name', { type: 'STRING', selectable: true, visible: true }),
        field('assignment', {
          type: 'ENTITY',
          referenceEntity: 'BranchAssignment',
          visible: true,
        }),
      ],
    };
    const nested = {
      BranchAssignment: {
        entityName: 'BranchAssignment',
        label: '',
        fields: [
          field('branch', {
            type: 'ENTITY',
            referenceEntity: 'BranchOffice',
            visible: false,
          }),
        ],
      },
      BranchOffice: {
        entityName: 'BranchOffice',
        label: '',
        fields: [field('id', { visible: false }), field('name', { type: 'STRING', visible: false })],
      },
    };
    expect(buildReportImplicitBranchFilters(root, 20, nested)).toEqual([
      { fieldName: 'assignment.branch.id', operator: 'in', values: [20] },
    ]);
  });
});
