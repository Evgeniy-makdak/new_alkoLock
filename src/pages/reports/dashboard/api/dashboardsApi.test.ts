import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockPostQuery = jest.fn<Promise<unknown>, unknown[]>();
const mockGetQuery = jest.fn<Promise<unknown>, unknown[]>();
const mockDeleteQuery = jest.fn<Promise<unknown>, unknown[]>();
const mockPutQuery = jest.fn<Promise<unknown>, unknown[]>();
const mockAppStoreGetState = jest.fn<unknown, []>();

jest.mock('@shared/api/baseQueryTypes', () => ({
  deleteQuery: (...args: unknown[]) => mockDeleteQuery(...args),
  getQuery: (...args: unknown[]) => mockGetQuery(...args),
  postQuery: (...args: unknown[]) => mockPostQuery(...args),
  putQuery: (...args: unknown[]) => mockPutQuery(...args),
}));

jest.mock('@shared/model/app_store/AppStore', () => ({
  appStore: {
    getState: () => mockAppStoreGetState(),
  },
}));

import { createDashboard, deleteDashboard, fetchDashboards } from './dashboardsApi';

const definition = {
  preset: 'FIXED' as const,
  rows: 2,
  cols: 2,
  description: 'Описание',
};

describe('dashboardsApi branch binding', () => {
  beforeEach(() => {
    mockPostQuery.mockReset();
    mockGetQuery.mockReset();
    mockDeleteQuery.mockReset();
    mockAppStoreGetState.mockReset();
  });

  it('posts selected branch id when creating a dashboard', async () => {
    mockAppStoreGetState.mockReturnValue({ selectedBranchState: { id: 35 } });
    mockPostQuery.mockResolvedValue({
      data: { id: 9, name: 'Новый', branch: { id: 35 } },
    });

    await createDashboard({
      name: 'Новый',
      visibility: 'private',
      definition,
    });

    expect(mockPostQuery).toHaveBeenCalledWith({
      url: 'api/v1/dashboards',
      data: {
        name: 'Новый',
        visibility: 'private',
        definition,
        branchId: 35,
      },
    });
  });

  it('keeps create payload without branch when current branch is missing', async () => {
    mockAppStoreGetState.mockReturnValue({ selectedBranchState: null });
    mockPostQuery.mockResolvedValue({
      data: { id: 9, name: 'Новый' },
    });

    await createDashboard({
      name: 'Новый',
      visibility: 'private',
      definition,
    });

    expect(mockPostQuery).toHaveBeenCalledWith({
      url: 'api/v1/dashboards',
      data: {
        name: 'Новый',
        visibility: 'private',
        definition,
      },
    });
  });

  it('deletes a dashboard by id without a branch parameter', async () => {
    mockDeleteQuery.mockResolvedValue({ data: null, isError: false });

    await deleteDashboard(14);

    expect(mockDeleteQuery).toHaveBeenCalledWith({
      url: 'api/v1/dashboards/14',
    });
  });

  it('still filters the dashboard list by the selected branch', async () => {
    mockAppStoreGetState.mockReturnValue({ selectedBranchState: { id: 35 } });
    mockGetQuery.mockResolvedValue({ data: [] });

    await fetchDashboards('ASC');

    expect(mockGetQuery).toHaveBeenCalledWith({
      url: 'api/v1/dashboards?page=0&size=200&sort=name,ASC&all.branch.id.in=35',
    });
  });
});
