import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PenLine, Upload } from 'lucide-react';
import TransactionsTable from '../components/transactions/TransactionsTable';
import TransactionModal from '../components/transactions/TransactionModal';
import Toast from '../components/ui/Toast';
import { getChannels, getTransactions } from '../services/transactionService';
import { formatRupiah } from '../utils/transactionUtils';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

function TransactionsPage() {
  const queryClient = useQueryClient();
  const [modalTab, setModalTab] = useState(null);
  const [search, setSearch] = useState('');
  const [sku, setSku] = useState('');
  const [kanal, setKanal] = useState('All');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [toastConfig, setToastConfig] = useState({ isOpen: false, message: '' });

  const limit = 10;
  const offset = (page - 1) * limit;
  const debouncedSearch = useDebouncedValue(search.trim());
  const debouncedSku = useDebouncedValue(sku.trim().toUpperCase());

  const {
    data: txResponse,
    isLoading,
    isError,
    error,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['transactions', { search: debouncedSearch, sku: debouncedSku, kanal, from, to, page }],
    queryFn: () =>
      getTransactions({
        search: debouncedSearch,
        sku: debouncedSku,
        kanal,
        from,
        to,
        limit,
        offset,
      }),
  });

  const { data: channels = [] } = useQuery({
    queryKey: ['channels'],
    queryFn: () => getChannels(),
  });

  const transactions = txResponse?.data || [];
  const meta = txResponse?.meta || { total: 0, limit, offset, totalRevenue: 0, totalQty: 0 };

  // Daftar kanal murni dari GET /api/channels.
  const channelOptions = ['All', ...channels.map((c) => c.kanal)];

  // Waktu data terakhir berhasil diambil dari API (bukan jam sekarang).
  const updatedAt = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    : '-';

  const handleSaveSuccess = (response) => {
    setModalTab(null);
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['stocks'] });
    queryClient.invalidateQueries({ queryKey: ['stock-summary'] });
    queryClient.invalidateQueries({ queryKey: ['stock-alerts'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });

    const warnings = response?.data?.warnings || [];
    const baseMsg = response?.message || 'Transaksi berhasil disimpan.';
    const fullMsg =
      warnings.length > 0 ? `${baseMsg} (${warnings[0].pesan})` : baseMsg;

    setToastConfig({ isOpen: true, message: fullMsg });
  };

  return (
    <div className="w-full">
      <div className="mb-4 flex items-center gap-2 text-sm text-gray-500">
        <span>Workspace</span>
        <span>/</span>
        <span className="font-medium text-gray-900">Transactions</span>
      </div>

      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex w-fit items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm">
            <span className="h-2 w-2 rounded-full bg-green-500" /> Last updated: {updatedAt}
          </span>
          {meta.total > 0 && (
            <span className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm">
              Total Omzet Filter: {formatRupiah(meta.totalRevenue || 0)}
            </span>
          )}
        </div>

        <div className="grid w-full grid-cols-1 gap-2 min-[390px]:grid-cols-2 md:flex md:w-auto md:items-center md:gap-3">
          <button
            type="button"
            onClick={() => setModalTab('manual')}
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 sm:text-sm md:px-4"
          >
            <PenLine size={16} /> Input Nota Manual
          </button>
          <button
            type="button"
            onClick={() => setModalTab('import')}
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#C6F25E] px-3 py-2 text-xs font-medium text-black hover:bg-[#b5e04c] sm:text-sm md:px-4"
          >
            <Upload size={16} /> Import Sales Report
          </button>
        </div>
      </div>

      {isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-red-600">
          <p className="font-bold">Gagal memuat data transaksi</p>
          <p className="text-sm">{error?.message}</p>
        </div>
      ) : (
        <TransactionsTable
          transactions={transactions}
          meta={meta}
          isLoading={isLoading}
          search={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          sku={sku}
          onSkuChange={(val) => {
            setSku(val);
            setPage(1);
          }}
          kanal={kanal}
          onKanalChange={(val) => {
            setKanal(val);
            setPage(1);
          }}
          channelOptions={channelOptions}
          from={from}
          onFromChange={(val) => {
            setFrom(val);
            setPage(1);
          }}
          to={to}
          onToChange={(val) => {
            setTo(val);
            setPage(1);
          }}
          page={page}
          onPageChange={setPage}
        />
      )}

      {modalTab && (
        <TransactionModal
          initialTab={modalTab}
          onClose={() => setModalTab(null)}
          onSave={handleSaveSuccess}
        />
      )}

      <Toast
        isOpen={toastConfig.isOpen}
        message={toastConfig.message}
        onClose={() => setToastConfig({ ...toastConfig, isOpen: false })}
      />
    </div>
  );
}

export default TransactionsPage;
