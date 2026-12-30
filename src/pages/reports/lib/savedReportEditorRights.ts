import { appStore } from '@shared/model/app_store/AppStore';

import { fetchSavedReportById } from '../dashboard/api/savedReportsApi';
import { fetchReportAccesses } from '../dashboard/api/reportAccessesApi';

function isReportsAdmin(): boolean {
  const state = appStore.getState();
  return (
    state.isAdmin ||
    Number(state.authId) === 1 ||
    state.permissions.includes('SYSTEM_GLOBAL_ADMIN')
  );
}

function reportPermissionNames(action: 'CREATE' | 'EDIT' | 'UPDATE'): string[] {
  return appStore
    .getState()
    .permissions.filter(
      (permission) => permission.includes('REPORT') && permission.includes(action),
    );
}

function hasAnyReportRolePermission(): boolean {
  return appStore.getState().permissions.some((permission) => permission.includes('REPORT'));
}

/** Право создать сохранённый отчёт из редактора. */
export function canCreateSavedReport(): boolean {
  if (isReportsAdmin()) return true;
  if (hasAnyReportRolePermission()) return reportPermissionNames('CREATE').length > 0;
  const permissions = appStore.getState().permissions;
  const readOnlyOnly =
    permissions.includes('PERMISSION_EVENTS_READ_ONLY_ROLE') &&
    !permissions.includes('PERMISSION_EVENTS_READ');
  return !readOnlyOnly;
}

/** Право перезаписать уже открытый сохранённый отчёт. */
export async function canUpdateSavedReport(reportId: number): Promise<boolean> {
  if (isReportsAdmin()) return true;
  if (hasAnyReportRolePermission()) {
    return (
      reportPermissionNames('EDIT').length > 0 || reportPermissionNames('UPDATE').length > 0
    );
  }

  const userId = Number(appStore.getState().authId);
  if (!Number.isFinite(userId) || userId <= 0) return false;

  try {
    const report = await fetchSavedReportById(reportId);
    if (report.author?.id === userId) return true;
  } catch {
    // Автор недоступен — проверяем список прав отчёта.
  }

  try {
    const accesses = await fetchReportAccesses(reportId);
    return accesses.some((entry) => entry.userId === userId && entry.level === 'edit');
  } catch {
    return false;
  }
}
