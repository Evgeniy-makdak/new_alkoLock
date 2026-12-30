import { appStore } from '@shared/model/app_store/AppStore';

import {
  createReportDashboardAllotment,
  deleteReportDashboardAllotment,
  fetchReportDashboardAllotments,
} from '../dashboard/api/reportDashboardAllotmentsApi';
import {
  fetchReportAccesses,
  grantReportAccess,
} from '../dashboard/api/reportAccessesApi';
import {
  deleteSavedReport,
  fetchSavedReportById,
  renameSavedReport,
  saveReportForEntity,
} from '../dashboard/api/savedReportsApi';
import type {
  DashboardAccessEntry,
  ReportDashboardAllotment,
  ReportDashboardAllotmentDefinition,
} from '../dashboard/types';

export type ReplaceSavedReportResult = {
  id: number;
  allotmentIdMap: Map<number, number>;
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function isDefinitionMismatch(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /не совпадают definition/i.test(message);
}

function grantBranchId(branchId?: number): number | undefined {
  const fromReport = Number(branchId);
  if (Number.isFinite(fromReport)) return fromReport;
  const current = Number(appStore.getState().selectedBranchState?.id);
  return Number.isFinite(current) ? current : undefined;
}

async function bindReportToDashboards(
  reportId: number,
  allotments: ReportDashboardAllotment[],
): Promise<ReportDashboardAllotment[]> {
  const created: ReportDashboardAllotment[] = [];
  for (const allotment of allotments) {
    const dashboardId = allotment.dashboard?.id;
    if (dashboardId == null) {
      throw new Error('Не удалось определить дашборд для переноса отчёта');
    }
    const next = await createReportDashboardAllotment({ reportId, dashboardId });
    created.push(...next);
  }
  return created;
}

async function grantCopiedAccesses(
  reportId: number,
  accesses: DashboardAccessEntry[],
  authorId: number | undefined,
  branchId?: number,
): Promise<void> {
  const currentUserId = Number(appStore.getState().authId);
  const grants = accesses
    .filter((entry) => entry.userId !== currentUserId)
    .map((entry) => ({ userId: entry.userId, level: entry.level }));
  if (
    authorId != null &&
    authorId !== currentUserId &&
    !grants.some((entry) => entry.userId === authorId)
  ) {
    grants.push({ userId: authorId, level: 'edit' });
  }
  if (grants.length) {
    await grantReportAccess(reportId, grants, branchId);
  }
}

/**
 * PUT /reports/{id} сейчас отвечает 409 даже на ту же definition.
 * Сохраняем новой записью: старую снимаем с дашбордов и удаляем, имя оставляем нужным.
 */
export async function replaceSavedReportDefinition(args: {
  reportId: number;
  name: string;
  previousName: string;
  visibility: string;
  entityName: string;
  previousEntityName: string;
  definition: ReportDashboardAllotmentDefinition;
  previousDefinition: ReportDashboardAllotmentDefinition;
  authorId?: number;
  branchId?: number;
}): Promise<ReplaceSavedReportResult> {
  const allotments = await fetchReportDashboardAllotments({
    page: 0,
    size: 500,
    reportId: { equals: args.reportId },
    isActiveEquals: true,
  });
  let previousAccesses: DashboardAccessEntry[] = [];
  try {
    previousAccesses = await fetchReportAccesses(args.reportId);
  } catch {
    previousAccesses = [];
  }

  const deletedAllotments: ReportDashboardAllotment[] = [];
  const createdAllotments: ReportDashboardAllotment[] = [];
  let saved: Awaited<ReturnType<typeof saveReportForEntity>> | null = null;
  let restored: Awaited<ReturnType<typeof saveReportForEntity>> | null = null;
  let oldReportDeleted = false;
  const branchId = grantBranchId(args.branchId);

  try {
    for (const allotment of allotments) {
      await deleteReportDashboardAllotment(allotment.id);
      deletedAllotments.push(allotment);
    }
    await deleteSavedReport(args.reportId);
    oldReportDeleted = true;

    saved = await saveReportForEntity(args.entityName, {
      name: args.name,
      visibility: args.visibility,
      entityName: args.entityName,
      definition: args.definition,
    });
    for (const allotment of allotments) {
      const dashboardId = allotment.dashboard?.id;
      if (dashboardId == null) {
        throw new Error('Не удалось определить дашборд для переноса отчёта');
      }
      const next = await createReportDashboardAllotment({
        reportId: saved.id,
        dashboardId,
      });
      createdAllotments.push(...next);
    }
    await grantCopiedAccesses(saved.id, previousAccesses, args.authorId, branchId);
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const allotment of createdAllotments) {
      try {
        await deleteReportDashboardAllotment(allotment.id);
      } catch (rollbackError) {
        rollbackErrors.push(errorMessage(rollbackError, 'не удалось удалить новую привязку'));
      }
    }
    if (saved) {
      try {
        await deleteSavedReport(saved.id);
      } catch (rollbackError) {
        rollbackErrors.push(errorMessage(rollbackError, 'не удалось удалить новый отчёт'));
      }
    }
    if (oldReportDeleted) {
      try {
        restored = await saveReportForEntity(args.previousEntityName, {
          name: args.previousName,
          visibility: args.visibility,
          entityName: args.previousEntityName,
          definition: args.previousDefinition,
        });
        const restoredAllotments = await bindReportToDashboards(restored.id, allotments);
        await grantCopiedAccesses(restored.id, previousAccesses, args.authorId, branchId);
        const restoredMap = new Map<number, number>();
        allotments.forEach((oldAllotment, index) => {
          const next = restoredAllotments[index];
          if (next?.id != null) restoredMap.set(oldAllotment.id, next.id);
        });
        const { retargetSavedReportLocally } = await import('../dashboard/model/dashboardStore');
        retargetSavedReportLocally(
          args.reportId,
          restored.id,
          { title: args.previousName, entityName: args.previousEntityName },
          restoredMap,
        );
      } catch (rollbackError) {
        rollbackErrors.push(errorMessage(rollbackError, 'не удалось восстановить исходный отчёт'));
      }
    } else {
      for (const allotment of deletedAllotments) {
        const dashboardId = allotment.dashboard?.id;
        if (dashboardId == null) continue;
        try {
          await createReportDashboardAllotment({ reportId: args.reportId, dashboardId });
        } catch (rollbackError) {
          rollbackErrors.push(errorMessage(rollbackError, 'не удалось восстановить привязку'));
        }
      }
    }
    if (rollbackErrors.length) {
      throw new Error(
        `${errorMessage(error, 'Не удалось сохранить отчёт')}; ` +
          `ошибка отката: ${rollbackErrors.join('; ')}`,
      );
    }
    throw error;
  }

  if (!saved) {
    throw new Error('Не удалось сохранить отчёт');
  }

  const allotmentIdMap = new Map<number, number>();
  const createdByDashboard = new Map<number, ReportDashboardAllotment[]>();
  for (const allotment of createdAllotments) {
    const dashboardId = allotment.dashboard?.id;
    if (dashboardId == null) continue;
    const matching = createdByDashboard.get(dashboardId) ?? [];
    matching.push(allotment);
    createdByDashboard.set(dashboardId, matching);
  }
  allotments.forEach((oldAllotment) => {
    const dashboardId = oldAllotment.dashboard?.id;
    const next =
      dashboardId == null ? undefined : createdByDashboard.get(dashboardId)?.shift();
    if (next?.id != null) allotmentIdMap.set(oldAllotment.id, next.id);
  });

  return { id: saved.id, allotmentIdMap };
}

/** Переименовать отчёт. Если PUT отклоняет definition, запись пересоздаётся с новым именем. */
export async function renameSavedReportPersist(
  id: number,
  name: string,
): Promise<ReplaceSavedReportResult> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Введите название отчёта');
  try {
    await renameSavedReport(id, trimmed);
    return { id, allotmentIdMap: new Map() };
  } catch (error) {
    if (!isDefinitionMismatch(error)) throw error;
  }

  const report = await fetchSavedReportById(id);
  const definition: unknown = report.definition;
  let parsed: ReportDashboardAllotmentDefinition | null = null;
  if (definition && typeof definition === 'object' && !Array.isArray(definition)) {
    parsed = definition as ReportDashboardAllotmentDefinition;
  } else if (typeof definition === 'string' && definition.trim()) {
    try {
      const value = JSON.parse(definition) as unknown;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        parsed = value as ReportDashboardAllotmentDefinition;
      }
    } catch {
      parsed = null;
    }
  }
  if (!parsed) {
    throw new Error('Не удалось получить параметры отчёта');
  }
  const entityName =
    report.entityName?.trim() ||
    (typeof parsed.entityName === 'string' ? parsed.entityName.trim() : '');
  if (!entityName) {
    throw new Error('Не удалось определить сущность отчёта');
  }
  const previousDefinition: ReportDashboardAllotmentDefinition = {
    ...parsed,
    entityName,
    pageableDto: parsed.pageableDto ?? { limit: 25, offset: 0, sort: [] },
  };
  return replaceSavedReportDefinition({
    reportId: id,
    name: trimmed,
    previousName: report.name?.trim() || trimmed,
    visibility: report.visibility || 'private',
    entityName,
    previousEntityName: entityName,
    definition: previousDefinition,
    previousDefinition,
    authorId: report.author?.id,
    branchId: report.branch?.id,
  });
}
