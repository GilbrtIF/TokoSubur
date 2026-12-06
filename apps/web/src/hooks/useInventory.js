import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchStockCatalog,
  fetchStockSummary,
  fetchStocks,
} from '../services/inventoryService';

const normalizeStatusFilter = (filter) => {
  if (!filter) return 'all';

  const normalized = String(filter).trim().toLowerCase().replace(/\s+/g, '_');
  if (normalized === 'all') return 'all';
  if (normalized === 'selisih') return 'selisih_opname';

  return normalized;
};

export function useInventory() {
  const [searchQuery, setSearchQueryState] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeFilter, setActiveFilterState] = useState('All');
  const [page, setPage] = useState(1);
  const limit = 10;
  const offset = (page - 1) * limit;
  const statusParam = normalizeStatusFilter(activeFilter);

  // Debounce mencegah request API dikirim untuk setiap karakter yang diketik.
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 400);

    return () => clearTimeout(timeoutId);
  }, [searchQuery]);

  const {
    data: stocksResult,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ['stocks', { search: debouncedSearch, status: statusParam, page, limit }],
    queryFn: () =>
      fetchStocks({
        search: debouncedSearch,
        status: statusParam,
        limit,
        offset,
      }),
  });

  const {
    data: summaryData,
    isLoading: isSummaryLoading,
    isError: isSummaryError,
    error: summaryError,
  } = useQuery({
    queryKey: ['stock-summary'],
    queryFn: fetchStockSummary,
  });

  const { data: catalogData = [] } = useQuery({
    queryKey: ['stocks-catalog'],
    queryFn: fetchStockCatalog,
  });

  const data = useMemo(() => stocksResult?.data ?? [], [stocksResult]);
  const catalogProducts = catalogData;
  const meta = stocksResult?.meta ?? { limit, offset, total: 0 };

  const setSearchQuery = (value) => {
    setSearchQueryState(value);
    setPage(1);
  };

  const setActiveFilter = (value) => {
    setActiveFilterState(value);
    setPage(1);
  };

  return {
    data,
    catalogProducts,
    summary: summaryData ?? {
      totalSkuAktif: 0,
      totalSelisihOpname: 0,
      prediksiRestock: 0,
      totalSkuKritis: 0,
      lastUpdatedDate: null,
    },
    meta,
    page,
    setPage,
    isLoading,
    isError,
    error,
    isSummaryLoading,
    isSummaryError,
    summaryError,
    searchQuery,
    setSearchQuery,
    activeFilter,
    setActiveFilter,
  };
}
