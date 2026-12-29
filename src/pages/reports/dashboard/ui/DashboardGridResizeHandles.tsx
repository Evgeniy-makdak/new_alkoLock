import { useEffect, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { MIN_DASHBOARD_TRACK_PX } from '../lib/dashboardGridSize';

import styles from './Dashboard.module.scss';

type TrackSize = { columnWidths: number[]; rowHeights: number[] };

type Props = {
  gridRef: RefObject<HTMLDivElement | null>;
  cols: number;
  rows: number;
  disabled: boolean;
  onPreview: (axis: 'col' | 'row', size: TrackSize) => void;
  onCommit: (axis: 'col' | 'row', size: TrackSize) => void;
};

type DragState = {
  axis: 'col' | 'row';
  index: number;
  start: number;
  columnWidths: number[];
  rowHeights: number[];
};

function readTracks(grid: HTMLDivElement, axis: 'col' | 'row'): number[] {
  const raw = axis === 'col' ? getComputedStyle(grid).gridTemplateColumns : getComputedStyle(grid).gridTemplateRows;
  return raw
    .split(' ')
    .map((part) => Number.parseFloat(part))
    .filter((value) => Number.isFinite(value) && value > 0);
}

function handleOffset(tracks: number[], index: number, gap: number): number {
  let offset = 0;
  for (let i = 0; i <= index; i += 1) offset += tracks[i] ?? 0;
  return offset + gap * index + gap / 2;
}

/** Границы столбцов и строк: перетаскивание меняет размер соседних ячеек. */
export function DashboardGridResizeHandles({
  gridRef,
  cols,
  rows,
  disabled,
  onPreview,
  onCommit,
}: Props) {
  const { t } = useTranslation();
  const [tracks, setTracks] = useState<TrackSize>({ columnWidths: [], rowHeights: [] });
  const [drag, setDrag] = useState<DragState | null>(null);
  const gap = 12;

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || disabled) return undefined;
    const measure = () => {
      setTracks({
        columnWidths: readTracks(grid, 'col'),
        rowHeights: readTracks(grid, 'row'),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [cols, disabled, gridRef, rows, drag]);

  if (disabled || tracks.columnWidths.length !== cols || tracks.rowHeights.length !== rows) {
    return null;
  }

  const startDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    axis: 'col' | 'row',
    index: number,
  ) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      axis,
      index,
      start: axis === 'col' ? event.clientX : event.clientY,
      columnWidths: tracks.columnWidths,
      rowHeights: tracks.rowHeights,
    });
  };

  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const delta = (drag.axis === 'col' ? event.clientX : event.clientY) - drag.start;
    const source = drag.axis === 'col' ? drag.columnWidths : drag.rowHeights;
    const next = source.slice();
    const first = next[drag.index] ?? 0;
    const second = next[drag.index + 1] ?? 0;
    const minDelta = MIN_DASHBOARD_TRACK_PX - first;
    const maxDelta = second - MIN_DASHBOARD_TRACK_PX;
    const shift = Math.max(minDelta, Math.min(maxDelta, delta));
    next[drag.index] = first + shift;
    next[drag.index + 1] = second - shift;
    onPreview(drag.axis, {
      columnWidths: drag.axis === 'col' ? next : drag.columnWidths,
      rowHeights: drag.axis === 'row' ? next : drag.rowHeights,
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const delta = (drag.axis === 'col' ? event.clientX : event.clientY) - drag.start;
    const source = drag.axis === 'col' ? drag.columnWidths : drag.rowHeights;
    const next = source.slice();
    const first = next[drag.index] ?? 0;
    const second = next[drag.index + 1] ?? 0;
    const shift = Math.max(
      MIN_DASHBOARD_TRACK_PX - first,
      Math.min(second - MIN_DASHBOARD_TRACK_PX, delta),
    );
    next[drag.index] = Math.round(first + shift);
    next[drag.index + 1] = Math.round(second - shift);
    const size = {
      columnWidths: drag.axis === 'col' ? next : drag.columnWidths,
      rowHeights: drag.axis === 'row' ? next : drag.rowHeights,
    };
    setDrag(null);
    onCommit(drag.axis, size);
  };

  return (
    <div className={styles.gridResizeLayer}>
      {tracks.columnWidths.slice(0, -1).map((_, index) => (
        <button
          key={`col-${index}`}
          type="button"
          className={styles.gridResizeCol}
          style={{ left: handleOffset(tracks.columnWidths, index, gap) }}
          aria-label={t('reports.dashboard.resizeColumn', 'Изменить ширину столбца {{n}}').replace(
            '{{n}}',
            String(index + 1),
          )}
          onPointerDown={(event) => startDrag(event, 'col', index)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
      ))}
      {tracks.rowHeights.slice(0, -1).map((_, index) => (
        <button
          key={`row-${index}`}
          type="button"
          className={styles.gridResizeRow}
          style={{ top: handleOffset(tracks.rowHeights, index, gap) }}
          aria-label={t('reports.dashboard.resizeRow', 'Изменить высоту строки {{n}}').replace(
            '{{n}}',
            String(index + 1),
          )}
          onPointerDown={(event) => startDrag(event, 'row', index)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
      ))}
    </div>
  );
}
