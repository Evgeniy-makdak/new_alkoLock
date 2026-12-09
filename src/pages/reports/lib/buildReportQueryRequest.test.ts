import { describe, expect, it, jest } from '@jest/globals';

import type { ReportEntityMetadata, ReportFieldDefinition } from '../types/reportApiTypes';
import { buildReportQueryRequest } from './buildReportQueryRequest';

jest.mock('./deviceActionReportOptions', () => ({
  formatDeviceNameSerialLabel: () => '',
}));
jest.mock('./eventsForFrontReportOptions', () => ({
  isEventsForFrontTypeListAttribute: () => false,
  resolveEventsForFrontLevelFilterApiFieldName: (fieldName: string) => fieldName,
}));

function field(fieldName: string, label: string): ReportFieldDefinition {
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
});
