import { putQuery } from '@shared/api/baseQueryTypes';

import { mapAccessLevelToPermission } from './dashboardAccessesApi';
import type { DashboardAccessLevel } from '../types';

const BASE = 'api/v1/report-accesses';

type GroupRight = { userId: number; permission: 'READ' | 'WRITE' };

type GrantReportAccessBody = {
  groupRights: GroupRight[];
  userIds: number[];
  /** Филиал отчёта: бэк ищет пользователей в этом филиале. */
  branchId?: number;
};

/**
 * PUT /api/v1/report-accesses/{reportId} — выдать права на отчёт.
 * Тело как в Swagger: groupRights + userIds, плюс branchId.
 */
export async function grantReportAccess(
  reportId: number,
  rights: Array<{ userId: number; level: DashboardAccessLevel }>,
  branchId?: number,
): Promise<void> {
  if (!rights.length) return;
  const groupRights: GroupRight[] = rights.map((right) => ({
    userId: right.userId,
    permission: mapAccessLevelToPermission(right.level),
  }));
  const data: GrantReportAccessBody = {
    groupRights,
    userIds: rights.map((right) => right.userId),
  };
  if (branchId != null && Number.isFinite(branchId)) {
    data.branchId = branchId;
  }
  const res = await putQuery<unknown, GrantReportAccessBody>({
    url: `${BASE}/${reportId}`,
    data,
  });
  if (res.isError) {
    throw new Error(res.detail || res.message || 'failed to grant report access');
  }
}
