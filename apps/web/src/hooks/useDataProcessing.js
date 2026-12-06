import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  getProcessingRuns,
  uploadProcessingRun,
} from '../services/dataProcessingService';

const RUNS_QUERY_KEY = ['data-processing-runs'];
const COUNTS_QUERY_KEY = ['data-processing-run-counts'];

const getTotal = (result) => Number(result?.pagination?.total ?? 0);

export function useProcessingRuns({ page = 1, limit = 10, status = '' } = {}) {
  const params = {
    page,
    limit,
    ...(status ? { status } : {}),
  };

  return useQuery({
    queryKey: [...RUNS_QUERY_KEY, params],
    queryFn: () => getProcessingRuns(params),
    placeholderData: keepPreviousData,
    staleTime: 15000,

    // Refresh otomatis ketika masih ada run yang sedang diproses.
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      const hasActiveRun = items.some((run) =>
        ['processing', 'importing'].includes(run.status)
      );

      return hasActiveRun ? 5000 : false;
    },
  });
}

export function useProcessingRunCounts() {
  const totalQuery = useQuery({
    queryKey: [...COUNTS_QUERY_KEY, 'all'],
    queryFn: () => getProcessingRuns({ page: 1, limit: 1 }),
    select: getTotal,
  });

  const reviewQuery = useQuery({
    queryKey: [...COUNTS_QUERY_KEY, 'needs_review'],
    queryFn: () =>
      getProcessingRuns({
        page: 1,
        limit: 1,
        status: 'needs_review',
      }),
    select: getTotal,
  });

  const approvedQuery = useQuery({
    queryKey: [...COUNTS_QUERY_KEY, 'approved'],
    queryFn: () =>
      getProcessingRuns({
        page: 1,
        limit: 1,
        status: 'approved',
      }),
    select: getTotal,
  });

  const failedQuery = useQuery({
    queryKey: [...COUNTS_QUERY_KEY, 'failed'],
    queryFn: () =>
      getProcessingRuns({
        page: 1,
        limit: 1,
        status: 'failed',
      }),
    select: getTotal,
  });

  return {
    counts: {
      total: totalQuery.data ?? 0,
      needsReview: reviewQuery.data ?? 0,
      approved: approvedQuery.data ?? 0,
      failed: failedQuery.data ?? 0,
    },
    isLoading: [
      totalQuery,
      reviewQuery,
      approvedQuery,
      failedQuery,
    ].some((query) => query.isLoading),
    isError: [
      totalQuery,
      reviewQuery,
      approvedQuery,
      failedQuery,
    ].some((query) => query.isError),
    refetch: () =>
      Promise.all([
        totalQuery.refetch(),
        reviewQuery.refetch(),
        approvedQuery.refetch(),
        failedQuery.refetch(),
      ]),
  };
}

export function useUploadProcessingRun() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ file, onUploadProgress }) =>
      uploadProcessingRun(file, onUploadProgress),

    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: RUNS_QUERY_KEY,
        }),
        queryClient.invalidateQueries({
          queryKey: COUNTS_QUERY_KEY,
        }),
      ]);
    },
  });
}