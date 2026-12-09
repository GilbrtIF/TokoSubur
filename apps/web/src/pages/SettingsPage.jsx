import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import ChangePasswordForm from '../components/settings/ChangePasswordForm';
import ReorderRow from '../components/settings/ReorderRow';
import TablePagination from '../components/inventory/TablePagination';
import Toast from '../components/ui/Toast';
import { fetchReorderSettings, updateReorderSetting } from '../services/settingsService';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

const PAGE_SIZE = 15;

function SettingsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rowErrors, setRowErrors] = useState({});
  const [toast, setToast] = useState({ isOpen: false, message: '' });
  const debouncedSearch = useDebouncedValue(search.trim());

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['reorder-settings', { search: debouncedSearch, page }],
    queryFn: () =>
      fetchReorderSettings({ search: debouncedSearch, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const mutation = useMutation({
    mutationFn: ({ sku, fields }) => updateReorderSetting(sku, fields),
    onSuccess: (_result, { sku }) => {
      setRowErrors((prev) => ({ ...prev, [sku]: '' }));
      setToast({ isOpen: true, message: `Pengaturan ${sku} berhasil disimpan.` });
      // Ambang stok memengaruhi status stok, alert restock, dan dashboard.
      queryClient.invalidateQueries({ queryKey: ['reorder-settings'] });
      queryClient.invalidateQueries({ queryKey: ['stocks'] });
      queryClient.invalidateQueries({ queryKey: ['stock-summary'] });
      queryClient.invalidateQueries({ queryKey: ['stock-alerts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err, { sku }) => {
      setRowErrors((prev) => ({ ...prev, [sku]: err.message }));
    },
  });

  const items = data?.data ?? [];
  const meta = data?.meta ?? { limit: PAGE_SIZE, offset: 0, total: 0 };

  return (
    <div className="w-full space-y-6">
      <div>
        <div className="mb-4 flex items-center gap-2 text-sm text-gray-500">
          <span>Workspace</span>
          <span>/</span>
          <span className="font-medium text-gray-900">Settings</span>
        </div>
        <h1 className="text-2xl font-bold text-gray-900">Pengaturan</h1>
        <p className="text-sm text-gray-500">
          Atur ambang stok untuk peringatan restock dan kelola akun Anda.
        </p>
      </div>

      <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:p-6">
        <h2 className="mb-1 text-base font-bold text-gray-900">Pengaturan Reorder per SKU</h2>
        <p className="mb-4 text-xs text-gray-500">
          Ambang efektif = stok minimum manual, jika kosong memakai titik pesan ulang, lalu stok pengaman.
        </p>

        <div className="relative mb-4 max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nama produk atau SKU"
            className="w-full rounded-xl border border-gray-100 bg-[#FAF9F6] py-2 pl-9 pr-3 text-sm"
          />
        </div>

        {isError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-600">
            <p className="font-bold">Gagal memuat pengaturan</p>
            <p>{error?.message}</p>
          </div>
        ) : isLoading ? (
          <div className="flex h-40 items-center justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-400">Tidak ada produk yang cocok.</p>
        ) : (<>
          <div className="space-y-3 lg:hidden">
            {items.map((item) => <ReorderRow
              key={`mobile-${item.sku}-${item.diperbaruiPada ?? ''}`}
              item={item}
              mobile
              isSaving={mutation.isPending && mutation.variables?.sku === item.sku}
              rowError={rowErrors[item.sku]}
              onSave={(sku, fields) => mutation.mutate({ sku, fields })}
            />)}
          </div>
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400">
                  <th className="py-2 pr-2 font-semibold">Produk</th>
                  <th className="px-2 py-2 text-center font-semibold">Stok</th>
                  <th className="px-2 py-2 font-semibold">Min. Manual</th>
                  <th className="px-2 py-2 font-semibold">Titik Pesan</th>
                  <th className="px-2 py-2 font-semibold">Stok Pengaman</th>
                  <th className="px-2 py-2 font-semibold">Lead Time (hari)</th>
                  <th className="px-2 py-2 text-center font-semibold">Ambang</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <ReorderRow
                    // key menyertakan diperbaruiPada agar draft ter-reset setelah data baru dari server.
                    key={`${item.sku}-${item.diperbaruiPada ?? ''}`}
                    item={item}
                    isSaving={mutation.isPending && mutation.variables?.sku === item.sku}
                    rowError={rowErrors[item.sku]}
                    onSave={(sku, fields) => mutation.mutate({ sku, fields })}
                  />
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}

        {meta.total > 0 && (
          <TablePagination
            page={page}
            limit={meta.limit}
            total={meta.total}
            currentCount={items.length}
            onPageChange={setPage}
          />
        )}
      </div>

      <ChangePasswordForm />

      <Toast
        isOpen={toast.isOpen}
        message={toast.message}
        onClose={() => setToast((current) => ({ ...current, isOpen: false }))}
      />
    </div>
  );
}

export default SettingsPage;
