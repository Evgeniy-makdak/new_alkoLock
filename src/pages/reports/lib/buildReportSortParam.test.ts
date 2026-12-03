import { describe, expect, it, jest } from '@jest/globals';

import type { Values } from '@shared/ui/search_multiple_select';
import type { ReportSelectedFieldPayload } from '../types/reportApiTypes';
import {
  buildComposeSortParams,
  buildReportSortFieldMap,
  buildReportSortParams,
  encodeReportSortParamForQuery,
  parseComposeSortRowsFromSortParams,
} from './buildReportSortParam';
import { SortsTypes } from '@shared/config/queryParamsEnums';

jest.mock('./reportEntityCompositeFields', () => ({
  expandCompositeFieldPath: (path: string): string[] => path.split('.'),
  isReportCompositeFieldPath: () => false,
  planReportCompositeResultColumns: () => ({
    displayColumnKeys: [] as string[],
    groups: [] as never[],
  }),
}));

jest.mock('./reportSelectedFieldAliases', () => ({
  encodeReportFieldAliasForApi: (value: string) => value.trim(),
  extractReportTableFieldLabelLeaf: (label: string) =>
    label.includes('->') ? label.slice(label.lastIndexOf('->') + 2).trim() : label.trim(),
}));

describe('report sort aliases', () => {
  const columns: Values = [
    { value: 'timestamp#2', label: 'Отчёт о событиях -> Максимум' },
    { value: 'timestamp', label: 'Отчёт о событиях -> Минимум' },
  ];
  const selectedFields: ReportSelectedFieldPayload[] = [
    { fieldName: 'timestamp', alias: 'Максимум', aggregation: 'max' },
    { fieldName: 'timestamp', alias: 'Минимум', aggregation: 'min' },
  ];

  it('sorts a cloned aggregate by its alias even when clone is ahead of original', () => {
    expect(
      buildComposeSortParams(
        [{ columnKey: 'timestamp#2', direction: 'ASC' }],
        undefined,
        selectedFields,
        columns,
      ),
    ).toEqual(['Максимум,ASC']);
  });

  it('restores the exact aliased clone sort row when editing', () => {
    expect(parseComposeSortRowsFromSortParams(['Максимум,DESC'], columns, selectedFields)).toEqual([
      expect.objectContaining({ columnKey: 'timestamp#2', direction: 'DESC' }),
    ]);
  });

  it('sorts aliased content columns by alias and keeps original fieldName for bare rows', () => {
    const map = buildReportSortFieldMap([
      { fieldName: 'timestamp', alias: 'Максимум', aggregation: 'max' },
      { fieldName: 'name' },
      { fieldName: 'name', alias: 'name_1' },
    ]);

    expect(map.get('Максимум')).toBe('Максимум');
    expect(map.get('name')).toBe('name');
    expect(map.get('name_1')).toBe('name_1');
  });

  it('sorts a non-aggregated clone by its alias so the arrow stays on the clone', () => {
    const cloneColumns: Values = [
      { value: 'name', label: 'Отчет по алкозамкам -> Наименование' },
      { value: 'name#2', label: 'Отчет по алкозамкам -> Наименование_1' },
    ];
    const cloneFields: ReportSelectedFieldPayload[] = [
      { fieldName: 'name', label: 'Отчет по алкозамкам -> Наименование' },
      {
        fieldName: 'name',
        label: 'Отчет по алкозамкам -> Наименование_1',
        alias: 'name_1',
      },
    ];

    expect(
      buildComposeSortParams(
        [{ columnKey: 'name#2', direction: 'ASC' }],
        undefined,
        cloneFields,
        cloneColumns,
      ),
    ).toEqual(['name_1,ASC']);

    const map = buildReportSortFieldMap(cloneFields);
    expect(map.get('name_1')).toBe('name_1');
    expect(map.get('name')).toBe('name');
  });

  it('URL-encodes non-ASCII sort aliases and preserves the direction separator', () => {
    expect(encodeReportSortParamForQuery('Максимум,ASC')).toBe(
      '%D0%9C%D0%B0%D0%BA%D1%81%D0%B8%D0%BC%D1%83%D0%BC,ASC',
    );
    expect(decodeURIComponent(encodeReportSortParamForQuery('Максимум,ASC'))).toBe('Максимум,ASC');
    expect(encodeReportSortParamForQuery('timestamp,DESC')).toBe('timestamp,DESC');
  });

  it('ignores stale grid sort fields that are absent from the current report map', () => {
    const map = buildReportSortFieldMap([
      { fieldName: 'timestamp' },
      { fieldName: 'id', aggregation: 'count' },
    ]);

    expect(
      buildReportSortParams([{ field: 'email', sort: SortsTypes.asc }], map),
    ).toEqual([]);
    expect(
      buildReportSortParams([{ field: 'timestamp', sort: SortsTypes.desc }], map),
    ).toEqual(['timestamp,DESC']);
  });
});
