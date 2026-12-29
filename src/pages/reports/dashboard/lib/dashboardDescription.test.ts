import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_DASHBOARD_LAYOUT_SIZE,
  buildDashboardDefinitionPayload,
  parseDashboardDefinition,
} from './dashboardDescription';

describe('parseDashboardDefinition', () => {
  it('reads flat FIXED/CUSTOM definition from backend', () => {
    expect(
      parseDashboardDefinition({
        preset: 'CUSTOM',
        rows: 6,
        cols: 1,
        description: 'Новый отчет уже не новый',
      }),
    ).toEqual({
      description: 'Новый отчет уже не новый',
      layout: { preset: 'custom', rows: 6, cols: 1 },
      gridSize: {},
      cellMerges: [],
    });
  });

  it('maps FIXED to fixed_2x2 with 2×2', () => {
    expect(
      parseDashboardDefinition({
        preset: 'FIXED',
        rows: 9,
        cols: 9,
        description: 'x',
      }),
    ).toEqual({
      description: 'x',
      layout: { preset: 'fixed_2x2', rows: 2, cols: 2 },
      gridSize: {},
      cellMerges: [],
    });
  });

  it('defaults layout to fixed 2×2 when preset missing', () => {
    expect(parseDashboardDefinition({ description: 'x' })).toEqual({
      description: 'x',
      layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
      gridSize: {},
      cellMerges: [],
    });
  });

  it('keeps legacy plain-string description and default layout', () => {
    expect(parseDashboardDefinition('Старое описание')).toEqual({
      description: 'Старое описание',
      layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
      gridSize: {},
      cellMerges: [],
    });
  });

  it('still reads legacy nested layout object', () => {
    expect(
      parseDashboardDefinition({
        description: 'A',
        layout: { preset: 'custom', rows: 3, cols: 3 },
      }),
    ).toEqual({
      description: 'A',
      layout: { preset: 'custom', rows: 3, cols: 3 },
      gridSize: {},
      cellMerges: [],
    });
  });

  it('reads custom column widths and row heights of this dashboard', () => {
    expect(
      parseDashboardDefinition({
        preset: 'CUSTOM',
        rows: 2,
        cols: 2,
        description: 'x',
        columnWidths: [2, 1],
        rowHeights: [240, 180],
      }).gridSize,
    ).toEqual({
      columnWidths: [2, 1],
      rowHeights: [240, 180],
    });
  });
});

describe('buildDashboardDefinitionPayload', () => {
  it('builds flat FIXED payload for create/update', () => {
    expect(buildDashboardDefinitionPayload('', { preset: 'fixed_2x2', rows: 2, cols: 2 })).toEqual({
      preset: 'FIXED',
      rows: 2,
      cols: 2,
      description: '—',
    });
  });

  it('builds flat CUSTOM payload', () => {
    expect(
      buildDashboardDefinitionPayload('desc', { preset: 'custom', rows: 6, cols: 1 }),
    ).toEqual({
      preset: 'CUSTOM',
      rows: 6,
      cols: 1,
      description: 'desc',
    });
  });
});
