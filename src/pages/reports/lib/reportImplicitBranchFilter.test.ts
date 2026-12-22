import { describe, expect, it, jest } from '@jest/globals';

import type { ReportEntityMetadata, ReportFieldDefinition } from '../types/reportApiTypes';
import {
  appendReportImplicitBranchFilters,
  applyReportImplicitBranchFilters,
  buildReportImplicitBranchFilters,
  combineReportImplicitBranchFiltersWithAnd,
  isReportImplicitBranchQueryFilter,
  isReportMetadataFieldVisible,
  restoreReportComposeFilterLogicOperator,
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

  it('keeps only assignment.branch.id when nested walk finds extra branch paths', () => {
    const root: ReportEntityMetadata = {
      entityName: 'MonitoringDevice',
      label: 'Отчет по алкозамкам',
      fields: [
        field('assignment', {
          type: 'ENTITY',
          referenceEntity: 'BranchAssignment',
          visible: true,
        }),
        field('vehicleBind', {
          type: 'ENTITY',
          referenceEntity: 'VehicleBind',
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
      VehicleBind: {
        entityName: 'VehicleBind',
        label: '',
        fields: [
          field('createdBy', {
            type: 'ENTITY',
            referenceEntity: 'User',
            visible: true,
          }),
          field('vehicle', {
            type: 'ENTITY',
            referenceEntity: 'Vehicle',
            visible: true,
          }),
        ],
      },
      User: {
        entityName: 'User',
        label: '',
        fields: [
          field('assignment', {
            type: 'ENTITY',
            referenceEntity: 'BranchAssignment',
            visible: true,
          }),
        ],
      },
      Vehicle: {
        entityName: 'Vehicle',
        label: '',
        fields: [
          field('assignment', {
            type: 'ENTITY',
            referenceEntity: 'BranchAssignment',
            visible: true,
          }),
        ],
      },
      BranchOffice: {
        entityName: 'BranchOffice',
        label: '',
        fields: [field('id', { visible: false })],
      },
    };
    expect(buildReportImplicitBranchFilters(root, 20, nested)).toEqual([
      { fieldName: 'assignment.branch.id', operator: 'in', values: [20] },
    ]);
  });

  it('uses device.assignment.branch.id only for AutoServiceHistory', () => {
    const root: ReportEntityMetadata = {
      entityName: 'AutoServiceHistory',
      label: 'Отчет по истории автосервиса',
      fields: [
        field('initiator', {
          type: 'ENTITY',
          referenceEntity: 'User',
          visible: true,
        }),
        field('device', {
          type: 'ENTITY',
          referenceEntity: 'MonitoringDevice',
          visible: true,
        }),
      ],
    };
    const nested = {
      User: {
        entityName: 'User',
        label: '',
        fields: [
          field('assignment', {
            type: 'ENTITY',
            referenceEntity: 'BranchAssignment',
            visible: true,
          }),
        ],
      },
      MonitoringDevice: {
        entityName: 'MonitoringDevice',
        label: '',
        fields: [
          field('assignment', {
            type: 'ENTITY',
            referenceEntity: 'BranchAssignment',
            visible: true,
          }),
        ],
      },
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
        fields: [field('id', { visible: false })],
      },
    };
    expect(buildReportImplicitBranchFilters(root, 20, nested)).toEqual([
      { fieldName: 'device.assignment.branch.id', operator: 'in', values: [20] },
    ]);
  });

  it('keeps only branch.id for DeviceEvent even if nested paths exist', () => {
    const root: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчет о событиях',
      fields: [
        field('branch.id', { visible: false }),
        field('user', { type: 'ENTITY', referenceEntity: 'User', visible: true }),
      ],
    };
    const nested = {
      User: {
        entityName: 'User',
        label: '',
        fields: [
          field('assignment', {
            type: 'ENTITY',
            referenceEntity: 'BranchAssignment',
            visible: true,
          }),
        ],
      },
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
        fields: [field('id', { visible: false })],
      },
    };
    expect(buildReportImplicitBranchFilters(root, 20, nested)).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [20] },
    ]);
  });

  it('ANDs implicit branch with a single user filter in the same group', () => {
    const next = applyReportImplicitBranchFilters(
      {
        selectedFields: [{ fieldName: 'timestamp', label: 'Дата' }],
        filters: [{ fieldName: 'timestamp', operator: 'eq', values: ['x'], group: 1 }],
      },
      metadata,
      20,
    );
    expect(next.filters).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [20], group: 1 },
      { fieldName: 'timestamp', operator: 'eq', values: ['x'], group: 1 },
    ]);
    expect(next.logicConnects).toEqual([{ groupNumber: 1, logicOperator: 'and' }]);
  });

  it('keeps user AND/OR and always ANDs branch with the user expression', () => {
    const next = combineReportImplicitBranchFiltersWithAnd(
      {
        selectedFields: [],
        filters: [
          { fieldName: 'timestamp', operator: 'eq', values: ['x'], group: 1 },
          { fieldName: 'name', operator: 'eq', values: ['y'], group: 1 },
          { fieldName: 'branch.id', operator: 'in', values: [20] },
        ],
        logicConnects: [{ groupNumber: 1, logicOperator: 'or' }],
      },
      metadata,
    );
    expect(next.filters).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [20], group: 1 },
      { fieldName: 'timestamp', operator: 'eq', values: ['x'], group: 2 },
      { fieldName: 'name', operator: 'eq', values: ['y'], group: 2 },
    ]);
    expect(next.logicConnects).toEqual([
      { groupNumber: 1, logicOperator: 'and' },
      { groupNumber: 2, logicOperator: 'or' },
    ]);
  });

  it('does not add logicConnects when only the implicit branch filter exists', () => {
    const next = applyReportImplicitBranchFilters(
      { selectedFields: [], filters: [] },
      metadata,
      20,
    );
    expect(next.filters).toEqual([{ fieldName: 'branch.id', operator: 'in', values: [20] }]);
    expect(next.logicConnects).toBeUndefined();
  });

  it('restores user logic operator without treating branch AND as the choice', () => {
    expect(
      restoreReportComposeFilterLogicOperator(
        {
          selectedFields: [],
          filters: [
            { fieldName: 'branch.id', operator: 'in', values: [20], group: 1 },
            { fieldName: 'timestamp', operator: 'eq', values: ['x'], group: 2 },
            { fieldName: 'name', operator: 'eq', values: ['y'], group: 2 },
          ],
          logicConnects: [
            { groupNumber: 1, logicOperator: 'and' },
            { groupNumber: 2, logicOperator: 'or' },
          ],
        },
        metadata,
      ),
    ).toBe('or');
    expect(
      restoreReportComposeFilterLogicOperator(
        {
          selectedFields: [],
          filters: [
            { fieldName: 'timestamp', operator: 'eq', values: ['x'], group: 1 },
            { fieldName: 'name', operator: 'eq', values: ['y'], group: 1 },
            { fieldName: 'branch.id', operator: 'in', values: [20] },
          ],
          logicConnects: [{ groupNumber: 1, logicOperator: 'and' }],
        },
        metadata,
      ),
    ).toBe('and');
  });
});
