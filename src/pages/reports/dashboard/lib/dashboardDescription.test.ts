import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_DASHBOARD_LAYOUT_SIZE,
  buildDashboardDefinitionPayload,
  parseDashboardDefinition,
} from './dashboardDescription';

describe('parseDashboardDefinition', () => {
  it('reads description + layout object from backend definition', () => {
    expect(
      parseDashboardDefinition({
        description: 'Новый отчет уже не новый',
        layout: { preset: 'custom', rows: 6, cols: 1 },
      }),
    ).toEqual({
      description: 'Новый отчет уже не новый',
      layout: { preset: 'custom', rows: 6, cols: 1 },
    });
  });

  it('defaults layout to fixed 2×2 when missing', () => {
    expect(parseDashboardDefinition({ description: 'x' })).toEqual({
      description: 'x',
      layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
    });
  });

  it('keeps legacy plain-string description and default layout', () => {
    expect(parseDashboardDefinition('Старое описание')).toEqual({
      description: 'Старое описание',
      layout: { ...DEFAULT_DASHBOARD_LAYOUT_SIZE },
    });
  });

  it('parses JSON-string definition', () => {
    expect(
      parseDashboardDefinition(
        JSON.stringify({
          description: 'A',
          layout: { preset: 'fixed_2x2', rows: 9, cols: 9 },
        }),
      ),
    ).toEqual({
      description: 'A',
      layout: { preset: 'fixed_2x2', rows: 2, cols: 2 },
    });
  });
});

describe('buildDashboardDefinitionPayload', () => {
  it('builds object for PUT/POST with placeholder description', () => {
    expect(
      buildDashboardDefinitionPayload('', { preset: 'custom', rows: 6, cols: 1 }),
    ).toEqual({
      description: '—',
      layout: { preset: 'custom', rows: 6, cols: 1 },
    });
  });
});
