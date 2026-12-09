import { describe, expect, it, jest } from '@jest/globals';

import {
  orderLabelsBySelectedFields,
  resolveOpenReportColumnHeaderLabels,
} from '../dashboard/lib/resolveOpenReportColumnHeaderLabels';
import { applyDashboardColumnHeaderLabelSnapshot } from '../dashboard/lib/applyDashboardColumnHeaderLabelSnapshot';
import { orderColumnKeysByHeaderHints } from './reportContentColumnOrder';
import { buildReportColumnHeaderLabelsFromComposeFields } from './reportSelectedFieldAliases';
import { restoreReportComposeTableFieldsFromQuery } from './restoreReportComposeTableFields';
import { formatReportAggregationHeaderSuffix } from './reportAggregationDisplay';
import type { ReportQueryRequest } from '../types/reportApiTypes';
import i18n from 'i18next';

jest.mock('./buildReportTableFieldOptions', () => ({
  isReportTableFieldLabelAutoQualified: (label: string) =>
    label.includes(' -> ') || label.includes(' · '),
  QUALIFIED_LABEL_SEPARATOR: ' · ',
  ROOT_ENTITY_LABEL_SEPARATOR: ' -> ',
}));
jest.mock('./reportEntityCompositeFields', () => ({
  expandCompositeFieldPath: (path: string) =>
    path.replace(/#\d+$/, '') === '__composite.User'
      ? ['surname', 'firstName', 'middleName']
      : [path],
  isReportCompositeFieldPath: (path: string) => path.split('.').includes('__composite'),
  planReportCompositeResultColumns: () => ({}),
}));
jest.mock('../dashboard/lib/resolveWidgetColumnHeaderLabels', () => ({
  resolveWidgetColumnHeaderLabels: async () => ({
    'user.name': 'Пользователь -> Имя',
  }),
}));


describe('resolveReportFieldAliasForApi', () => {
  it('emits leaf(fieldName)_N for a cloned row', async () => {
    const { resolveReportFieldAliasForApi } = await import('./reportSelectedFieldAliases');
    expect(
      resolveReportFieldAliasForApi(
        'Пользователь -> Пользова_1',
        'user.fullName',
        'user.fullName',
        'Пользователь',
        { isClone: true, cloneSequence: 1 },
      ),
    ).toBe('fullName_1');
    expect(
      resolveReportFieldAliasForApi(
        'Отчет о событиях -> Дата_2',
        'timestamp',
        'timestamp',
        'Дата',
        { isClone: true, cloneSequence: 2 },
      ),
    ).toBe('timestamp_2');
  });

  it('does not emit alias for rename without cloning', async () => {
    const { resolveReportFieldAliasForApi } = await import('./reportSelectedFieldAliases');
    expect(
      resolveReportFieldAliasForApi('Моя_дата', 'timestamp', 'timestamp', 'Дата'),
    ).toBeUndefined();
    expect(
      resolveReportFieldAliasForApi('Моя дата', 'timestamp', 'timestamp', 'Дата'),
    ).toBeUndefined();
    expect(
      resolveReportFieldAliasForApi(
        'Отчет о событиях -> Дата',
        'timestamp',
        'timestamp',
        'Дата',
      ),
    ).toBeUndefined();
  });
});

describe('buildCloneReportFieldAlias', () => {
  it('uses only the top-level fieldName segment plus _N', async () => {
    const { buildCloneReportFieldAlias } = await import('./reportSelectedFieldAliases');
    expect(buildCloneReportFieldAlias('user.fullName', 1)).toBe('fullName_1');
    expect(buildCloneReportFieldAlias('timestamp', 2)).toBe('timestamp_2');
    expect(buildCloneReportFieldAlias('user.fullName', 0)).toBeUndefined();
  });
});

describe('claimUniqueCloneReportFieldAlias', () => {
  it('keeps leaf_N when free and qualifies with path on collision', async () => {
    const { claimUniqueCloneReportFieldAlias } = await import('./reportSelectedFieldAliases');
    const used = new Set<string>();
    expect(claimUniqueCloneReportFieldAlias('initiator.fullName', 1, used)).toBe('fullName_1');
    expect(claimUniqueCloneReportFieldAlias('handler.fullName', 1, used)).toBe(
      'handler_fullName_1',
    );
    expect(used.has('fullName_1')).toBe(true);
    expect(used.has('handler_fullName_1')).toBe(true);
  });
});

describe('cloned report column labels', () => {
  it('does not restore legacy ФИО labels as a synthetic table field', () => {
    const selectedFields = [
      { fieldName: 'user.name' },
      { fieldName: 'surname' },
      { fieldName: 'firstName' },
      { fieldName: 'middleName' },
    ];
    const labels = {
      'user.name': 'Отчет по пользователям -> Пользователь',
      '__composite.User': 'Отчет по пользователям -> ФИО',
    };

    expect(
      restoreReportComposeTableFieldsFromQuery(selectedFields, labels).map((field) => field.value),
    ).toEqual(['user.name', 'surname', 'firstName', 'middleName']);
  });

  it('reapplies the UI label snapshot after the dashboard list reloads', () => {
    const widget: Parameters<typeof applyDashboardColumnHeaderLabelSnapshot>[0] = {
      title: 'Отчёт',
      entityName: 'Users',
      body: {
        selectedFields: [
          { fieldName: 'user.name', alias: 'Имя_1' },
          { fieldName: 'user.name' },
        ],
        filters: [],
      },
      preferredViewMode: 'table' as const,
      reportId: 7,
    };
    const columnHeaderLabels = {
      'user.name#2': 'Пользователь -> Имя_1',
      'user.name': 'Пользователь -> Имя',
      Имя_1: 'Пользователь -> Имя_1',
    };
    const snapshots = {
      '7': {
        selectedFields: [...widget.body.selectedFields].reverse(),
        columnHeaderLabels,
      },
    };

    expect(applyDashboardColumnHeaderLabelSnapshot(widget, snapshots).columnHeaderLabels).toEqual(
      columnHeaderLabels,
    );
  });

  it('keeps a clone moved above its original associated with its own label', () => {
    const tableFields = [
      { value: 'user.name#2', label: 'Пользователь -> Имя_1' },
      { value: 'user.name', label: 'Пользователь -> Имя' },
    ];
    const selectedFields = [{ fieldName: 'user.name', alias: 'Имя_1' }, { fieldName: 'user.name' }];
    const labels = buildReportColumnHeaderLabelsFromComposeFields(tableFields, selectedFields);

    expect(labels['Имя_1']).toBe('Пользователь -> Имя_1');
    expect(Object.keys(labels).slice(0, 2)).toEqual(['user.name#2', 'user.name']);
    expect(restoreReportComposeTableFieldsFromQuery(selectedFields, labels)).toEqual(tableFields);
  });

  it('associates a clone alias with its row when the original has no alias', () => {
    const tableFields = [
      { value: 'user.name', label: 'Пользователь -> Имя' },
      { value: 'user.name#2', label: 'Пользователь -> Имя_1' },
    ];
    const selectedFields = [{ fieldName: 'user.name' }, { fieldName: 'user.name', alias: 'Имя_1' }];
    const labels = buildReportColumnHeaderLabelsFromComposeFields(tableFields, selectedFields);

    expect(labels['Имя_1']).toBe('Пользователь -> Имя_1');
    expect(restoreReportComposeTableFieldsFromQuery(selectedFields, labels)).toEqual(tableFields);
  });

  it('keeps the clone label when the original is omitted (hidden)', () => {
    const tableFields = [
      { value: 'user.fullName', label: 'Пользователь -> Пользователь' },
      { value: 'user.fullName#2', label: 'Пользователь -> Пользователь_1' },
    ];
    // Оригинал скрыт и исключён из selectedFields (omit) — остаётся только клон.
    const selectedFields = [{ fieldName: 'user.fullName', alias: 'fullName_1' }];
    const labels = buildReportColumnHeaderLabelsFromComposeFields(tableFields, selectedFields);

    expect(labels['fullName_1']).toBe('Пользователь -> Пользователь_1');
  });

  it('preserves a user-edited clone alias without restoring the entity prefix', () => {
    const tableFields = [
      { value: 'user.name#2', label: 'Пользователь -> Короткое имя_1' },
      { value: 'user.name', label: 'Имя пользователя' },
    ];
    const selectedFields = [
      { fieldName: 'user.name', alias: 'Короткое_имя_1' },
      { fieldName: 'user.name', alias: 'Имя_пользователя' },
    ];
    const labels = buildReportColumnHeaderLabelsFromComposeFields(tableFields, selectedFields);

    expect(restoreReportComposeTableFieldsFromQuery(selectedFields, labels)).toEqual(tableFields);
  });

  it('orders result columns by the explicit composition keys', () => {
    const labels = {
      'user.name#2': 'Пользователь -> Имя_1',
      'user.name': 'Пользователь -> Имя',
      Имя_1: 'Пользователь -> Имя_1',
    };
    const selectedFields = [{ fieldName: 'user.name', alias: 'Имя_1' }, { fieldName: 'user.name' }];
    const contentKeys = ['Имя_1', 'user.name'];
    const aliasKeys = new Set(selectedFields.map((field) => field.alias).filter(Boolean));
    const headerHints = Object.keys(labels).filter(
      (key) => !aliasKeys.has(key) || selectedFields.some((field) => field.fieldName === key),
    );

    expect(orderColumnKeysByHeaderHints(contentKeys, headerHints, selectedFields)).toEqual([
      'Имя_1',
      'user.name',
    ]);
  });

  it('keeps composition-key order when dashboard labels are resolved for reopening', () => {
    const labels = {
      'user.name#2': 'Пользователь -> Имя_1',
      'user.name': 'Пользователь -> Имя',
      Имя_1: 'Пользователь -> Имя_1',
    };
    const selectedFields = [{ fieldName: 'user.name', alias: 'Имя_1' }, { fieldName: 'user.name' }];

    const ordered = orderLabelsBySelectedFields(labels, selectedFields);
    expect(
      Object.keys(ordered).filter((key) => key === 'user.name' || key.startsWith('user.name#')),
    ).toEqual(['user.name#2', 'user.name']);
  });

  it('restores a clone full label and first position from its numbered alias', async () => {
    const body: ReportQueryRequest = {
      selectedFields: [
        { fieldName: 'user.name', alias: 'Имя_1' },
        { fieldName: 'user.name' },
      ],
      filters: [],
    };

    const labels = await resolveOpenReportColumnHeaderLabels('Users', body);

    expect(labels['Имя_1']).toBe('Пользователь -> Имя_1');
    expect(
      restoreReportComposeTableFieldsFromQuery(body.selectedFields, labels),
    ).toEqual([
      { value: 'user.name#2', label: 'Пользователь -> Имя_1' },
      { value: 'user.name', label: 'Пользователь -> Имя' },
    ]);
  });

  it('restores the entity prefix when an aggregated source label is used for a system clone', async () => {
    const body: ReportQueryRequest = {
      selectedFields: [
        { fieldName: 'timestamp', aggregation: 'min' },
        { fieldName: 'timestamp', alias: 'Дата_1', aggregation: 'max' },
      ],
      filters: [],
    };
    const aggregationSuffix = formatReportAggregationHeaderSuffix('min', i18n.t.bind(i18n));
    const labels = await resolveOpenReportColumnHeaderLabels('DeviceEvent', body, {
      timestamp: `Отчёт о событиях -> Дата${aggregationSuffix}`,
    });

    expect(labels['Дата_1']).toBe('Отчёт о событиях -> Дата_1');
  });
});
