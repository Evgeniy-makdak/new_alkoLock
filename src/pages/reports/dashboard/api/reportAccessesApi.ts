import { UsersApi } from '@shared/api/baseQuerys';
import { getQuery, putQuery } from '@shared/api/baseQueryTypes';

import {
  mapAccessLevelToPermission,
  mapPermissionToAccessLevel,
} from './dashboardAccessesApi';
import type { DashboardAccessEntry, DashboardAccessLevel } from '../types';

const BASE = 'api/v1/report-accesses';

/** Порция прав за один запрос. */
const ACCESS_PAGE_SIZE = 500;

type GroupRight = { userId: number; permission: 'READ' | 'WRITE' };

type BackendReportAccessDto = {
  id?: number;
  report?: { id?: number } | null;
  permission?: 'READ' | 'WRITE' | string | null;
  user?: {
    id?: number;
    email?: string;
    login?: string;
    firstName?: string;
    surname?: string;
    middleName?: string;
    fullName?: string;
  } | null;
  isActive?: boolean;
};

type GrantReportAccessBody = {
  groupRights: GroupRight[];
  // userIds: number[];
  /** Филиал, в котором выдаются права: бэк ищет пользователей в этом филиале. */
  branchId?: number;
};

type RevokeReportAccessBody = {
  userIds: number[];
  /** Филиал, в котором снимаются права. */
  branchId?: number;
};

function unwrap<T>(res: {
  data: T | null;
  isError?: boolean;
  message?: string;
  detail?: string;
}): T {
  if (res.isError || res.data == null) {
    throw new Error(res.detail || res.message || 'report-accesses request failed');
  }
  return res.data;
}

function userLabelOf(user: NonNullable<BackendReportAccessDto['user']>): string {
  return (
    (user.fullName ?? '').trim() ||
    [user.surname, user.firstName, user.middleName].filter(Boolean).join(' ').trim() ||
    user.email ||
    user.login ||
    `ID ${user.id}`
  );
}

const userFullNameCache = new Map<number, string>();

async function resolveUserFullName(userId: number): Promise<string> {
  const cached = userFullNameCache.get(userId);
  if (cached) return cached;
  try {
    const res = await UsersApi.getUser(userId);
    if (res.isError || res.data == null) return '';
    const user = res.data as {
      fullName?: string;
      surname?: string;
      firstName?: string;
      middleName?: string;
    };
    const name =
      (user.fullName ?? '').trim() ||
      [user.surname, user.firstName, user.middleName].filter(Boolean).join(' ').trim();
    if (name) userFullNameCache.set(userId, name);
    return name;
  } catch {
    return '';
  }
}

function withBranchId<T extends { branchId?: number }>(data: T, branchId?: number): T {
  if (branchId != null && Number.isFinite(branchId)) {
    data.branchId = branchId;
  }
  return data;
}

/** GET /api/v1/report-accesses для одного отчёта. */
export async function fetchReportAccesses(reportId: number): Promise<DashboardAccessEntry[]> {
  const res = await getQuery<BackendReportAccessDto[] | { content?: BackendReportAccessDto[] }>({
    url: `${BASE}?page=0&size=${ACCESS_PAGE_SIZE}&all.report.id.equals=${reportId}`,
  });
  const data = unwrap(res);
  const list = Array.isArray(data) ? data : (data.content ?? []);

  const entries: DashboardAccessEntry[] = [];
  for (const item of list) {
    if (item.isActive === false) continue;
    const userId = item.user?.id;
    if (userId == null || !item.user) continue;
    entries.push({
      userId,
      userLabel: userLabelOf(item.user),
      level: mapPermissionToAccessLevel(item.permission),
    });
  }
  await Promise.all(
    entries.map(async (entry, index) => {
      const hasFullName = list.find((item) => item.user?.id === entry.userId)?.user?.fullName;
      if (hasFullName?.trim()) return;
      const name = await resolveUserFullName(entry.userId);
      if (name) entries[index] = { ...entry, userLabel: name };
    }),
  );
  return entries;
}

/** PUT /api/v1/report-accesses/{reportId} — выдать/изменить права. */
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
  const data = withBranchId<GrantReportAccessBody>(
    {
      groupRights,
      // userIds: rights.map((right) => right.userId),
    },
    branchId,
  );
  const res = await putQuery<unknown, GrantReportAccessBody>({
    url: `${BASE}/${reportId}`,
    data,
  });
  if (res.isError) {
    throw new Error(res.detail || res.message || 'failed to grant report access');
  }
}

/**
 * Для выдачи прав на дашборд: если у пользователя ещё нет прав на отчёт,
 * добавить только чтение. Уже выданные права не менять.
 */
export async function ensureReportReadAccess(
  reportId: number,
  userIds: number[],
  branchId?: number,
  authorUserId?: number,
): Promise<void> {
  const uniqueIds = [...new Set(userIds.filter((id) => Number.isFinite(id) && id > 0))];
  if (!uniqueIds.length) return;
  const accesses = await fetchReportAccesses(reportId);
  const have = new Set(accesses.map((entry) => entry.userId));
  if (authorUserId != null && Number.isFinite(authorUserId) && authorUserId > 0) {
    have.add(authorUserId);
  }
  const missing = uniqueIds
    .filter((userId) => !have.has(userId))
    .map((userId) => ({ userId, level: 'view' as const }));
  await grantReportAccess(reportId, missing, branchId);
}

/** PUT /api/v1/report-accesses/{reportId}/revoke — отозвать права. */
export async function revokeReportAccess(
  reportId: number,
  userIds: number[],
  branchId?: number,
): Promise<void> {
  if (!userIds.length) return;
  const res = await putQuery<unknown, RevokeReportAccessBody>({
    url: `${BASE}/${reportId}/revoke`,
    data: withBranchId<RevokeReportAccessBody>({ userIds }, branchId),
  });
  if (res.isError) {
    throw new Error(res.detail || res.message || 'failed to revoke report access');
  }
}
