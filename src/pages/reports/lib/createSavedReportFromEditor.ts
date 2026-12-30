import {
  isDuplicateReportNameError,
  saveReportForEntity,
} from '../dashboard/api/savedReportsApi';
import { reportSortParamsToPageableSort } from '../dashboard/lib/mapAllotmentToWidget';
import type { ReportDashboardAllotmentDefinition } from '../dashboard/types';
import type { ReportQueryContext } from '../model/reportGenerationStore';

function definitionFromEditorContext(
  ctx: ReportQueryContext,
): ReportDashboardAllotmentDefinition {
  return {
    ...ctx.body,
    entityName: ctx.entityName,
    filters: (ctx.body.filters ?? []).filter((filter) => {
      if (!Array.isArray(filter.values)) return true;
      if (!filter.values.length) return false;
      return filter.values.every((value) => value !== '' && value != null);
    }),
    pageableDto: {
      limit: 25,
      offset: 0,
      sort: reportSortParamsToPageableSort(ctx.sort),
    },
  };
}

/** Создать сохранённый отчёт из текущего результата редактора. @returns текст ошибки или id. */
export async function createSavedReportFromEditor(
  ctx: ReportQueryContext,
  name: string,
): Promise<{ id: number } | { error: string }> {
  const trimmed = name.trim();
  if (!trimmed) return { error: 'Введите название отчёта' };
  try {
    const saved = await saveReportForEntity(ctx.entityName, {
      name: trimmed,
      visibility: 'private',
      entityName: ctx.entityName,
      definition: definitionFromEditorContext(ctx),
    });
    return { id: saved.id };
  } catch (error) {
    if (isDuplicateReportNameError(error)) {
      return {
        error: `Отчёт с названием «${trimmed}» уже существует. Укажите другое название или выберите его из сохранённых.`,
      };
    }
    return {
      error: error instanceof Error && error.message ? error.message : 'Не удалось сохранить отчёт',
    };
  }
}
