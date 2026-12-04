import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import InventoryHeader from '../components/inventory/InventoryHeader';
import SummaryCard from '../components/inventory/SummaryCard';
import InventoryToolbar from '../components/inventory/InventoryToolbar';
import InventoryTable from '../components/inventory/InventoryTable';
import TablePagination from '../components/inventory/TablePagination';
import ManualStockModal from '../components/inventory/ManualStockModal';
import OpnameModal from '../components/inventory/OpnameModal';
import Toast from '../components/ui/Toast';
import { useInventory } from '../hooks/useInventory';

function InventoryPage() {
  const queryClient = useQueryClient();
  const {
    data,
    catalogProducts,
    summary,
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
  } = useInventory();

  const [isStockModalOpen, setIsStockModalOpen] = useState(false);
  const [stockModalTab, setStockModalTab] = useState('import');
  const [isOpnameOpen, setIsOpnameOpen] = useState(false);
  const [toastConfig, setToastConfig] = useState({ isOpen: false, message: '' });

  const handleOpenImport = () => {
    setStockModalTab('import');
    setIsStockModalOpen(true);
  };

  const handleOpenManual = () => {
    setStockModalTab('manual');
    setIsStockModalOpen(true);
  };

  const refreshInventoryData = (message) => {
    queryClient.invalidateQueries({ queryKey: ['stocks'] });
    queryClient.invalidateQueries({ queryKey: ['stocks-catalog'] });
    queryClient.invalidateQueries({ queryKey: ['stock-summary'] });
    queryClient.invalidateQueries({ queryKey: ['opname-sheet'] });
    // Data turunan di halaman lain ikut berubah saat stok berubah.
    queryClient.invalidateQueries({ queryKey: ['stock-alerts'] });
    queryClient.invalidateQueries({ queryKey: ['stock-history'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });

    if (message) {
      setToastConfig({ isOpen: true, message });
    }
  };

  const handleStockSuccess = (result) => {
    const message = result?.message || 'Mutasi stok berhasil disimpan ke database.';
    refreshInventoryData(message);
  };

  const handleOpnameSuccess = (result) => {
    const message = result?.message || 'Hasil stok opname berhasil disimpan.';
    refreshInventoryData(message);
  };

  const formatSummaryValue = (value) => {
    if (isSummaryLoading) return '…';
    if (isSummaryError) return '—';
    return String(value ?? 0);
  };

  return (
    <div className="w-full">
    <InventoryHeader
      lastUpdatedDate={summary.lastUpdatedDate}
      onImportClick={handleOpenImport}
      onManualStockClick={handleOpenManual}
      onOpnameClick={() => setIsOpnameOpen(true)}
    />

      {/* KPI diambil dari GET /api/stocks/summary untuk seluruh SKU aktif. */}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <SummaryCard title="Total SKU Aktif" value={formatSummaryValue(summary.totalSkuAktif)} />
        <SummaryCard
          title="Total SKU Selisih Opname"
          value={formatSummaryValue(summary.totalSelisihOpname)}
          valueColor="text-purple-600"
        />
        <SummaryCard
          title="Prediksi SKU untuk Restock"
          value={formatSummaryValue(summary.prediksiRestock)}
        />
        <SummaryCard
          title="Total SKU Kritis"
          value={formatSummaryValue(summary.totalSkuKritis)}
          valueColor="text-red-500"
        />
      </div>

      {isSummaryError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          Gagal memuat ringkasan stok: {summaryError?.message || 'Terjadi kesalahan.'}
        </div>
      )}

      <InventoryToolbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
      />

      {isError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-red-600"
        >
          <p className="font-bold">Gagal memuat data inventaris</p>
          <p className="text-sm">{error?.message || 'Terjadi kesalahan saat mengambil data stok.'}</p>
        </div>
      ) : isLoading ? (
        <div className="flex h-64 items-center justify-center rounded-2xl border border-gray-100 bg-white">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-gray-900" />
        </div>
      ) : (
        <>
          <InventoryTable data={data} />
          <TablePagination
            page={page}
            limit={meta.limit}
            total={meta.total}
            currentCount={data.length}
            onPageChange={setPage}
          />
        </>
      )}

      <ManualStockModal
        key={stockModalTab}
        isOpen={isStockModalOpen}
        initialTab={stockModalTab}
        products={catalogProducts}
        onClose={() => setIsStockModalOpen(false)}
        onSuccess={handleStockSuccess}
      />

      <OpnameModal
        isOpen={isOpnameOpen}
        onClose={() => setIsOpnameOpen(false)}
        onSuccess={handleOpnameSuccess}
      />

      <Toast
        isOpen={toastConfig.isOpen}
        message={toastConfig.message}
        onClose={() => setToastConfig((current) => ({ ...current, isOpen: false }))}
      />
    </div>
  );
}

export default InventoryPage;
