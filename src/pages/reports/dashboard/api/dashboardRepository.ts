import {
  allotmentToWidgetBinding,
  buildLayoutFromWidgets,
  collectAllotmentIdsFromLayout,
  mapBackendDashboardToReportDashboard,
  parseBackendDashboardId,
} from '../lib/mapAllotmentToWidget';
import {
  buildDashboardDefinitionPayload,
  dashboardDefinitionHasGridSize,
  parseDashboardDefinition,
  stripDashboardGridSizeFromDefinition,
} from '../lib/dashboardDescription';
import {
  applyDashboardGridSize,
  clearStoredDashboardGridSize,
  readDashboardGridSize,
  readStoredDashboardGridSize,
  writeStoredDashboardGridSize,
  type DashboardGridSize,
} from '../lib/dashboardGridSize';
import {
  applyDashboardCellMerges,
  clearStoredDashboardCellMerges,
  normalizeDashboardCellMerges,
  readStoredDashboardCellMerges,
  writeStoredDashboardCellMerges,
} from '../lib/dashboardCellMerge';
import type {
  BackendDashboardDto,
  DashboardAccessEntry,
  DashboardCellMerge,
  DashboardLayout,
  DashboardWidgetBinding,
  ReportDashboard,
  ReportDashboardAllotment,
} from '../types';
import { fetchDashboardAccesses } from './dashboardAccessesApi';
import {
  createDashboard as createDashboardRequest,
  deleteDashboard as deleteDashboardRequest,
  fetchDashboardById,
  fetchDashboards,
  updateDashboard as updateDashboardRequest,
  type DashboardsListSortDirection,
} from './dashboardsApi';
import {
  deleteReportDashboardAllotment,
  fetchReportDashboardAllotments,
} from './reportDashboardAllotmentsApi';

export type DashboardRepository = {
  list: (sortDirection?: DashboardsListSortDirection) => Promise<ReportDashboard[]>;
  getById: (id: string) => Promise<ReportDashboard | null>;
  save: (dashboard: ReportDashboard) => Promise<ReportDashboard>;
  remove: (id: string) => Promise<void>;
};

/** Раскладка (из привязок отчётов) и права дашборда — только из ответов бэка. */
async function hydrateDashboard(dto: BackendDashboardDto): Promise<ReportDashboard> {
  const mapped = mapBackendDashboardToReportDashboard(dto);
  const backendId = parseBackendDashboardId(mapped.id);
  if (backendId == null) return mapped;

  const [allotments, access] = await Promise.all([
    fetchReportDashboardAllotments({
      page: 0,
      size: 200,
      dashboardId: { equals: backendId },
      isActiveEquals: true,
    })
      .catch((): ReportDashboardAllotment[] => []),
    fetchDashboardAccesses(backendId).catch((): DashboardAccessEntry[] => []),
  ]);

  const widgets: DashboardWidgetBinding[] = [];
  for (const allotment of [...allotments].sort((a, b) => a.id - b.id)) {
    const widget = allotmentToWidgetBinding(allotment);
    if (widget) widgets.push(widget);
  }

  const parsed = parseDashboardDefinition(dto.definition);
  return {
    ...mapped,
    layout: applyDashboardCellMerges(
      applyDashboardGridSize(
        buildLayoutFromWidgets(widgets, parsed.layout),
        resolveDashboardGridSize(mapped.id, parsed.gridSize, parsed.layout.rows, parsed.layout.cols),
      ),
      resolveDashboardCellMerges(
        mapped.id,
        parsed.cellMerges,
        parsed.layout.rows,
        parsed.layout.cols,
      ),
    ),
    // владелец отображается отдельно, в «дополнительных» пользователях его быть не должно
    access: access.filter((entry) => entry.userId !== mapped.ownerUserId),
  };
}

/** Снимает привязки отчётов дашборда. Сами отчёты остаются — они могут быть на других дашбордах. */
async function removeDashboardAllotments(dashboard: ReportDashboard): Promise<void> {
  const allotmentIds = new Set(collectAllotmentIdsFromLayout(dashboard.layout));
  const backendId = parseBackendDashboardId(dashboard.id);

  if (backendId != null) {
    try {
      const remote = await fetchReportDashboardAllotments({
        page: 0,
        size: 500,
        dashboardId: { equals: backendId },
      });
      for (const item of remote) {
        if (item?.id != null) allotmentIds.add(item.id);
      }
    } catch {
      // best-effort
    }
  }

  await Promise.all(
    [...allotmentIds].map(async (id) => {
      try {
        await deleteReportDashboardAllotment(id);
      } catch {
        // ignore
      }
    }),
  );
}

/**
 * Allotments для карточек списка: параллельно по каждому dashboardId.equals
 * (как в hydrateDashboard), с изоляцией ошибок.
 *
 * Нельзя одним `dashboardId.in=…`: бэк при битом definition любого отчёта
 * отвечает 409 «Не удалось прочитать определение отчёта» на весь batch.
 * Accesses по-прежнему только в getById.
 */
async function fetchAllotmentsGroupedByDashboardId(
  dashboardIds: number[],
): Promise<Map<number, ReportDashboardAllotment[]>> {
  const grouped = new Map<number, ReportDashboardAllotment[]>();
  if (!dashboardIds.length) return grouped;

  await Promise.all(
    dashboardIds.map(async (dashboardId) => {
      const allotments = await fetchReportDashboardAllotments({
        page: 0,
        size: 200,
        dashboardId: { equals: dashboardId },
        isActiveEquals: true,
      }).catch((): ReportDashboardAllotment[] => []);
      grouped.set(dashboardId, allotments);
    }),
  );
  return grouped;
}

/** definition с бэка важнее локальной копии; локальная — если бэк размеры не вернул. */
function resolveDashboardGridSize(
  dashboardId: string,
  fromDefinition: DashboardGridSize,
  rows: number,
  cols: number,
): DashboardGridSize {
  if (fromDefinition.columnWidths || fromDefinition.rowHeights) return fromDefinition;
  const stored = readStoredDashboardGridSize(dashboardId);
  return stored ? readDashboardGridSize(stored, rows, cols) : {};
}

function resolveDashboardCellMerges(
  dashboardId: string,
  fromDefinition: DashboardCellMerge[],
  rows: number,
  cols: number,
): DashboardCellMerge[] {
  if (fromDefinition.length) return fromDefinition;
  const stored = readStoredDashboardCellMerges(dashboardId);
  return stored ? normalizeDashboardCellMerges(stored, rows, cols) : [];
}

function layoutFromDashboardAllotments(
  allotments: ReportDashboardAllotment[] | undefined,
  definition: BackendDashboardDto['definition'],
  dashboardId: string,
): DashboardLayout {
  const widgets: DashboardWidgetBinding[] = [];
  for (const allotment of [...(allotments ?? [])].sort((a, b) => a.id - b.id)) {
    const widget = allotmentToWidgetBinding(allotment);
    if (widget) widgets.push(widget);
  }
  const parsed = parseDashboardDefinition(definition);
  const layout = buildLayoutFromWidgets(widgets, parsed.layout);
  const sized = applyDashboardGridSize(
    layout,
    resolveDashboardGridSize(dashboardId, parsed.gridSize, layout.rows, layout.cols),
  );
  return applyDashboardCellMerges(
    sized,
    resolveDashboardCellMerges(dashboardId, parsed.cellMerges, sized.rows, sized.cols),
  );
}

/**
 * Репозиторий поверх API бэка (без localStorage):
 * - dashboards: name, visibility, definition (= { preset, rows, cols, description });
 * - report-dashboard-allotments: привязанные отчёты → ячейки сетки;
 * - dashboard-accesses: права пользователей.
 */
export const localDashboardRepository: DashboardRepository = {
  async list(sortDirection: DashboardsListSortDirection = 'ASC') {
    const remote = await fetchDashboards(sortDirection);
    const dashboardIds = remote
      .map((dto) => dto.id)
      .filter((id): id is number => id != null && Number.isFinite(id));
    // Allotments по id (параллельно) → «Сетка · виджетов»; без batch.in (409 на битом definition).
    // Accesses не грузим здесь (дорого по UsersApi) — только при открытии getById.
    const allotmentsByDashboardId = await fetchAllotmentsGroupedByDashboardId(dashboardIds);

    return remote.map((dto) => {
      const mapped = mapBackendDashboardToReportDashboard(dto);
      if (dto.id == null || !Number.isFinite(dto.id)) return mapped;
      return {
        ...mapped,
        layout: layoutFromDashboardAllotments(
          allotmentsByDashboardId.get(dto.id),
          dto.definition,
          String(dto.id),
        ),
      };
    });
  },

  async getById(id) {
    const backendId = parseBackendDashboardId(id);
    if (backendId == null) return null;
    try {
      return await hydrateDashboard(await fetchDashboardById(backendId));
    } catch {
      return null;
    }
  },

  async save(dashboard) {
    const backendId = parseBackendDashboardId(dashboard.id);
    const visibility = dashboard.visibility || 'private';
    const name = dashboard.name.trim();
    const description = dashboard.description.trim();
    const definition = buildDashboardDefinitionPayload(description, {
      preset: dashboard.layout.preset,
      rows: dashboard.layout.rows,
      cols: dashboard.layout.cols,
      columnWidths: dashboard.layout.columnWidths,
      rowHeights: dashboard.layout.rowHeights,
      cellMerges: dashboard.layout.cellMerges,
    });
    writeStoredDashboardGridSize(dashboard.id, {
      columnWidths: dashboard.layout.columnWidths,
      rowHeights: dashboard.layout.rowHeights,
    });
    writeStoredDashboardCellMerges(dashboard.id, dashboard.layout.cellMerges);

    if (backendId != null) {
      const dto = await saveDashboardDefinition(backendId, { name, visibility, definition });
      const mapped = mapBackendDashboardToReportDashboard(dto, {
        layout: dashboard.layout,
        access: dashboard.access,
      });
      return {
        ...mapped,
        // PUT-ответ может не содержать id/author — оставляем данные сохраняемого дашборда
        id: dashboard.id,
        ownerUserId: mapped.ownerUserId || dashboard.ownerUserId,
        ownerLabel: mapped.ownerLabel || dashboard.ownerLabel,
        name: name || mapped.name,
        description,
        visibility,
        layout: dashboard.layout,
      };
    }

    // Новый дашборд: POST, затем (если бэк не принял name) PUT с названием.
    const created = await createDashboardRequest({ name, visibility, definition });
    let dto = created;
    if (created.id != null && (created.name ?? '').trim() !== name) {
      dto = await saveDashboardDefinition(created.id, { name, visibility, definition });
    }
    if (created.id != null) {
      writeStoredDashboardGridSize(String(created.id), {
        columnWidths: dashboard.layout.columnWidths,
        rowHeights: dashboard.layout.rowHeights,
      });
      writeStoredDashboardCellMerges(String(created.id), dashboard.layout.cellMerges);
      if (dashboard.id !== String(created.id)) {
        clearStoredDashboardGridSize(dashboard.id);
        clearStoredDashboardCellMerges(dashboard.id);
      }
    }
    const mapped = mapBackendDashboardToReportDashboard(dto.id != null ? dto : created, {
      layout: dashboard.layout,
      access: dashboard.access,
    });
    return {
      ...mapped,
      id: String(created.id ?? mapped.id),
      name: name || mapped.name,
      description,
      visibility,
      layout: dashboard.layout,
    };
  },

  async remove(id) {
    const current = await this.getById(id);
    if (current) {
      await removeDashboardAllotments(current);
    }
    const backendId = parseBackendDashboardId(id);
    if (backendId != null) {
      await deleteDashboardRequest(backendId);
    }
    clearStoredDashboardGridSize(id);
    clearStoredDashboardCellMerges(id);
  },
};

/**
 * PUT definition. Если бэк отверг дополнительные поля размеров,
 * повторяем прежнее тело без них — имя, описание и сетка сохраняются как раньше.
 */
async function saveDashboardDefinition(
  id: number,
  dataForUpdate: { name: string; visibility: string; definition: ReturnType<typeof buildDashboardDefinitionPayload> },
) {
  try {
    return await updateDashboardRequest(id, { dataForUpdate });
  } catch (error) {
    if (!dashboardDefinitionHasGridSize(dataForUpdate.definition)) throw error;
    return await updateDashboardRequest(id, {
      dataForUpdate: {
        ...dataForUpdate,
        definition: stripDashboardGridSizeFromDefinition(dataForUpdate.definition),
      },
    });
  }
}
