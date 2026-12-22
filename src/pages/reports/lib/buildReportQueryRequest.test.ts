import { describe, expect, it, jest } from '@jest/globals';

import type {
  ReportEntityMetadata,
  ReportFieldDefinition,
  ReportOutputRow,
} from '../types/reportApiTypes';
import { buildReportQueryRequest } from './buildReportQueryRequest';
import { reportOutputOperationKey } from './reportOutputFilterKeys';

jest.mock('./deviceActionReportOptions', () => ({
  formatDeviceNameSerialLabel: () => '',
}));
jest.mock('./eventsForFrontReportOptions', () => ({
  isEventsForFrontTypeListAttribute: () => false,
  resolveEventsForFrontLevelFilterApiFieldName: (fieldName: string) => fieldName,
}));

function field(
  fieldName: string,
  label: string,
  extra: Partial<ReportFieldDefinition> = {},
): ReportFieldDefinition {
  return {
    fieldName,
    label,
    alias: null,
    type: 'STRING',
    filterable: true,
    sortable: true,
    groupable: true,
    selectable: true,
    aggregation: null,
    availableOperations: [],
    availableFunctions: [],
    ...extra,
  };
}

describe('buildReportQueryRequest', () => {
  it('sends each metadata-provided user field independently', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'User',
      label: 'Отчет по пользователям',
      fields: [
        field('fullName', 'Пользователь'),
        field('surname', 'Фамилия'),
        field('firstName', 'Имя'),
        field('middleName', 'Отчество'),
      ],
    };

    const request = buildReportQueryRequest({
      metadata,
      outputRows: [],
      fallbackReportTableFields: [
        { value: 'fullName', label: 'Отчет по пользователям -> Пользователь' },
        { value: 'surname', label: 'Отчет по пользователям -> Фамилия' },
        { value: 'firstName', label: 'Отчет по пользователям -> Имя' },
        { value: 'middleName', label: 'Отчет по пользователям -> Отчество' },
      ],
    });

    expect(request.selectedFields).toEqual([
      { fieldName: 'fullName', label: 'Отчет по пользователям -> Пользователь' },
      { fieldName: 'surname', label: 'Отчет по пользователям -> Фамилия' },
      { fieldName: 'firstName', label: 'Отчет по пользователям -> Имя' },
      { fieldName: 'middleName', label: 'Отчет по пользователям -> Отчество' },
    ]);
  });

  it('sends leaf(fieldName)_N as alias for a cloned compose row', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчёт о событиях',
      fields: [field('user.fullName', 'Пользователь')],
    };

    const request = buildReportQueryRequest({
      metadata,
      outputRows: [],
      fallbackReportTableFields: [
        { value: 'user.fullName', label: 'Пользователь -> Пользователь' },
        { value: 'user.fullName#2', label: 'Пользователь -> Пользова_1' },
      ],
    });

    expect(request.selectedFields).toEqual([
      { fieldName: 'user.fullName', label: 'Пользователь -> Пользователь' },
      {
        fieldName: 'user.fullName',
        label: 'Пользователь -> Пользова_1',
        alias: 'fullName_1',
      },
    ]);
  });

  it('qualifies clone alias with field path when leaf_N collides across entities', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'AutoServiceHistory',
      label: 'Отчет по истории автосервиса',
      fields: [
        field('initiator.fullName', 'Пользователь'),
        field('handler.fullName', 'Пользователь'),
      ],
    };

    const request = buildReportQueryRequest({
      metadata,
      outputRows: [],
      fallbackReportTableFields: [
        { value: 'initiator.fullName', label: 'Инициатор -> Пользователь' },
        { value: 'initiator.fullName#2', label: 'Инициатор -> Пользователь_1' },
        { value: 'handler.fullName', label: 'Обработчик -> Пользователь' },
        { value: 'handler.fullName#2', label: 'Обработчик -> Пользователь_1' },
      ],
    });

    expect(request.selectedFields).toEqual([
      { fieldName: 'initiator.fullName', label: 'Инициатор -> Пользователь' },
      {
        fieldName: 'initiator.fullName',
        label: 'Инициатор -> Пользователь_1',
        alias: 'fullName_1',
      },
      { fieldName: 'handler.fullName', label: 'Обработчик -> Пользователь' },
      {
        fieldName: 'handler.fullName',
        label: 'Обработчик -> Пользователь_1',
        alias: 'handler_fullName_1',
      },
    ]);
  });

  it('does not send alias for a renamed base row (label only)', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчёт о событиях',
      fields: [field('user', 'Пользователь')],
    };

    const request = buildReportQueryRequest({
      metadata,
      outputRows: [],
      fallbackReportTableFields: [
        { value: 'user', label: 'Мой пользователь' },
      ],
    });

    expect(request.selectedFields).toEqual([
      {
        fieldName: 'user',
        label: 'Мой пользователь',
      },
    ]);
  });

  it('does not change user filter grouping when implicit branch is absent', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчёт о событиях',
      fields: [field('code', 'Код'), field('name', 'Имя')],
    };
    const request = buildReportQueryRequest({
      metadata,
      outputRows: [
        outputRow('primary', 'code', 'x'),
        outputRow('row-2', 'name', 'y'),
      ],
      logicOperator: 'or',
      fallbackReportTableFields: [{ value: 'code', label: 'Код' }],
    });
    expect(request.filters).toEqual([
      { fieldName: 'code', operator: 'eq', values: ['x'], group: 1 },
      { fieldName: 'name', operator: 'eq', values: ['y'], group: 1 },
    ]);
    expect(request.logicConnects).toEqual([{ groupNumber: 1, logicOperator: 'or' }]);
  });

  it('ANDs implicit branch.id with the first user filter', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчёт о событиях',
      fields: [
        field('code', 'Код'),
        field('branch.id', 'Филиал', { visible: false, type: 'INTEGER' }),
      ],
    };
    const request = buildReportQueryRequest({
      metadata,
      outputRows: [outputRow('primary', 'code', 'x')],
      fallbackReportTableFields: [{ value: 'code', label: 'Код' }],
      branchId: 20,
    });
    expect(request.filters).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [20], group: 1 },
      { fieldName: 'code', operator: 'eq', values: ['x'], group: 1 },
    ]);
    expect(request.logicConnects).toEqual([{ groupNumber: 1, logicOperator: 'and' }]);
  });

  it('keeps user OR between remaining filters and ANDs the implicit branch', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчёт о событиях',
      fields: [
        field('code', 'Код'),
        field('name', 'Имя'),
        field('branch.id', 'Филиал', { visible: false, type: 'INTEGER' }),
      ],
    };
    const request = buildReportQueryRequest({
      metadata,
      outputRows: [
        outputRow('primary', 'code', 'x'),
        outputRow('row-2', 'name', 'y'),
      ],
      logicOperator: 'or',
      fallbackReportTableFields: [{ value: 'code', label: 'Код' }],
      branchId: 20,
    });
    expect(request.filters).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [20], group: 1 },
      { fieldName: 'code', operator: 'eq', values: ['x'], group: 2 },
      { fieldName: 'name', operator: 'eq', values: ['y'], group: 2 },
    ]);
    expect(request.logicConnects).toEqual([
      { groupNumber: 1, logicOperator: 'and' },
      { groupNumber: 2, logicOperator: 'or' },
    ]);
  });

  it('keeps user AND between remaining filters', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчёт о событиях',
      fields: [
        field('code', 'Код'),
        field('name', 'Имя'),
        field('branch.id', 'Филиал', { visible: false, type: 'INTEGER' }),
      ],
    };
    const request = buildReportQueryRequest({
      metadata,
      outputRows: [
        outputRow('primary', 'code', 'x'),
        outputRow('row-2', 'name', 'y'),
      ],
      logicOperator: 'and',
      fallbackReportTableFields: [{ value: 'code', label: 'Код' }],
      branchId: 20,
    });
    expect(request.logicConnects).toEqual([
      { groupNumber: 1, logicOperator: 'and' },
      { groupNumber: 2, logicOperator: 'and' },
    ]);
  });

  it('keeps pair grouping of three user filters after ANDing the branch', () => {
    const metadata: ReportEntityMetadata = {
      entityName: 'DeviceEvent',
      label: 'Отчёт о событиях',
      fields: [
        field('code', 'Код'),
        field('name', 'Имя'),
        field('status', 'Статус'),
        field('branch.id', 'Филиал', { visible: false, type: 'INTEGER' }),
      ],
    };
    const request = buildReportQueryRequest({
      metadata,
      outputRows: [
        outputRow('primary', 'code', 'x'),
        outputRow('row-2', 'name', 'y'),
        outputRow('row-3', 'status', 'z'),
      ],
      logicOperator: 'or',
      fallbackReportTableFields: [{ value: 'code', label: 'Код' }],
      branchId: 20,
    });
    expect(request.filters).toEqual([
      { fieldName: 'branch.id', operator: 'in', values: [20], group: 1 },
      { fieldName: 'code', operator: 'eq', values: ['x'], group: 2 },
      { fieldName: 'name', operator: 'eq', values: ['y'], group: 2 },
      { fieldName: 'status', operator: 'eq', values: ['z'], group: 3 },
    ]);
    expect(request.logicConnects).toEqual([
      { groupNumber: 1, logicOperator: 'and' },
      { groupNumber: 2, logicOperator: 'or' },
      { groupNumber: 3, logicOperator: 'or' },
    ]);
  });
});

function outputRow(id: string, fieldName: string, value: string): ReportOutputRow {
  return {
    id,
    selectedOutputFields: [{ value: fieldName, label: fieldName }],
    reportTableFields: [{ value: fieldName, label: fieldName }],
    filterSelections: {
      [fieldName]: [{ value, label: value }],
      [reportOutputOperationKey(id)]: [{ value: 'eq', label: 'eq' }],
    },
    nestedEntityFilterByField: {},
  };
}
