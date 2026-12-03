import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDiff } from '../utils/opnameData';
import { todayString } from '../utils/stockUtils';
import { fetchOpnameSheet, saveOpname } from '../services/opnameService';

const STEPS = [
  {
    key: 'sku',
    title: 'Produk Jual per SKU',
    desc: 'Hitung kemasan yang siap dijual di toko',
    searchLabel: 'Cari Produk / SKU',
    placeholder: 'Cari nama produk atau SKU',
    tableLabel: 'Produk',
  },
  {
    key: 'bulk',
    title: 'Bahan Induk di Gudang',
    desc: 'Hitung karung/jeriken utuh yang belum dipecah',
    searchLabel: 'Cari Bahan Induk / Kode',
    placeholder: 'Cari nama bahan induk atau kode',
    tableLabel: 'Bahan induk',
  },
];

/**
 * Mengelola state, pengambilan data, validasi, dan penyimpanan stok opname.
 * Kontrak API dan query key sengaja dipertahankan dari implementasi sebelumnya.
 */
export default function useOpname({ onClose, onSuccess }) {
  const queryClient = useQueryClient();

  const [step, setStep] = useState('sku');
  const [date, setDate] = useState(todayString());
  const [search, setSearch] = useState('');
  const [values, setValues] = useState({ sku: {}, bulk: {} });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const skuQuery = useQuery({
    queryKey: ['opname-sheet', 'sku'],
    queryFn: () => fetchOpnameSheet('sku'),
  });

  const indukQuery = useQuery({
    queryKey: ['opname-sheet', 'induk'],
    queryFn: () => fetchOpnameSheet('induk'),
  });

  const products = useMemo(
    () =>
      (skuQuery.data?.items ?? []).map((item) => ({
        sku: item.sku,
        name: item.nama,
        stock: item.stokSistemTampil,
        unit: item.satuanTampil,
      })),
    [skuQuery.data],
  );

  const bulkItems = useMemo(
    () =>
      (indukQuery.data?.items ?? []).map((item) => ({
        sku: item.sku,
        name: item.nama,
        stock: item.stokSistemTampil,
        unit: item.satuanTampil,
      })),
    [indukQuery.data],
  );

  const current = STEPS.find((item) => item.key === step) ?? STEPS[0];
  const activeQuery = step === 'sku' ? skuQuery : indukQuery;
  const activeItems = step === 'sku' ? products : bulkItems;

  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return activeItems.filter((item) =>
      `${item.name ?? ''} ${item.sku ?? ''}`.toLowerCase().includes(keyword),
    );
  }, [search, activeItems]);

  // Tutup dengan Escape seperti perilaku modal sebelumnya.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  const handleChange = (sku, field, value) => {
    setError('');

    setValues((previous) => ({
      ...previous,
      [step]: {
        ...previous[step],
        [sku]: {
          physical: '',
          reason: '',
          note: '',
          ...previous[step][sku],
          [field]: value,
        },
      },
    }));
  };

  const filled = (key) => {
    const items = key === 'sku' ? products : bulkItems;

    return items
      .map((item) => ({ item, value: values[key][item.sku] }))
      .filter(({ value }) => value && value.physical !== '')
      .map(({ item, value }) => ({
        sku: item.sku,
        system: item.stock,
        physical: Number(value.physical),
        diff: getDiff(item, value.physical),
        reason: value.reason,
        note: String(value.note ?? '').trim(),
      }));
  };

  const diffCount = useMemo(
    () => filled(step).filter((item) => item.diff !== 0).length,
    // filled is derived from the current products and values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step, products, bulkItems, values],
  );

  const switchStep = (nextStep) => {
    if (nextStep !== 'sku' && nextStep !== 'bulk') return;
    setStep(nextStep);
    setSearch('');
    setError('');
  };

  const handleSave = async () => {
    if (saving) return;

    const sku = filled('sku');
    const bulk = filled('bulk');

    if (sku.length + bulk.length === 0) {
      setError('Isi stok fisik minimal satu baris.');
      return;
    }

    const invalidReason = [...sku, ...bulk].some(
      (item) => item.diff !== 0 && !item.reason,
    );

    if (invalidReason) {
      setError('Pilih alasan selisih untuk baris yang stok fisiknya berbeda.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      // Payload dan urutan penyimpanan tetap dikelola oleh opnameService.
      const result = await saveOpname({ date, sku, bulk });

      onSuccess?.(result, { date, sku, bulk });
      onClose();
    } catch (err) {
      if (err.savedSku) {
        // SKU sudah tersimpan. Kosongkan hanya bagian SKU agar tidak duplikat.
        setValues((previous) => ({ ...previous, sku: {} }));

        queryClient.invalidateQueries({ queryKey: ['stocks'] });
        queryClient.invalidateQueries({ queryKey: ['stock-summary'] });
        queryClient.invalidateQueries({ queryKey: ['stock-history'] });
        queryClient.invalidateQueries({ queryKey: ['opname-sheet'] });
      }

      setError(err.message || 'Gagal menyimpan opname.');
    } finally {
      setSaving(false);
    }
  };

  return {
    step,
    date,
    search,
    values,
    error,
    saving,
    current,
    activeQuery,
    visible,
    diffCount,
    isLoadingSheet: activeQuery.isLoading,
    setDate,
    setSearch,
    setError,
    handleChange,
    switchStep,
    handleSave,
  };
}
