import { describe, expect, it } from '@jest/globals';

import { countDashboardWidgets, resizeDashboardLayout } from './dashboardLayout';
import type { DashboardLayout, DashboardWidgetBinding } from '../types';

function widget(title: string): DashboardWidgetBinding {
  return {
    title,
    entityName: 'User',
    body: { selectedFields: [], filters: [] },
    preferredViewMode: 'table',
  };
}

/** 4×2 с 6 виджетами — как дефолт buildLayoutFromWidgets для 6 отчётов. */
function layout4x2WithSix(): DashboardLayout {
  const titles = ['a', 'b', 'c', 'd', 'e', 'f'];
  const cells = [];
  let i = 0;
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      cells.push({
        id: `cell-${row}-${col}`,
        row,
        col,
        widget: i < titles.length ? widget(titles[i]) : null,
      });
      i += 1;
    }
  }
  return { preset: 'custom', rows: 4, cols: 2, cells };
}

describe('resizeDashboardLayout', () => {
  it('packs all widgets into 6×1 instead of dropping col=1 reports', () => {
    const next = resizeDashboardLayout(layout4x2WithSix(), 6, 1, 'custom');
    expect(next.rows).toBe(6);
    expect(next.cols).toBe(1);
    expect(countDashboardWidgets(next)).toBe(6);
    expect(next.cells.map((cell) => cell.widget?.title ?? null)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
    ]);
  });

  it('keeps cell ids for packed widgets (no remount churn)', () => {
    const prev = layout4x2WithSix();
    const filledIds = prev.cells.filter((cell) => cell.widget).map((cell) => cell.id);
    const next = resizeDashboardLayout(prev, 6, 1, 'custom');
    expect(next.cells.filter((cell) => cell.widget).map((cell) => cell.id)).toEqual(filledIds);
  });
});
