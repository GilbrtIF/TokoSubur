import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  createTransaction,
  getChannels,
  getSellableProducts,
} from '../services/transactionService';
import { todayString } from '../utils/transactionUtils';
import { lineTotal, validateManualNota } from '../utils/manualNotaUtils';

function useManualNota({ onSave }) {
  const [date, setDate] = useState(todayString());
  const [kanal, setKanal] = useState('Offline');
  const [noNota, setNoNota] = useState('');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const EMPTY_LIST = [];

  const productsQuery = useQuery({
    queryKey: ['sellable-products'],
    queryFn: () => getSellableProducts(),
  });

  const channelsQuery = useQuery({
    queryKey: ['channels'],
    queryFn: () => getChannels(),
  });

  const products = productsQuery.data ?? EMPTY_LIST;
  const channels = channelsQuery.data ?? EMPTY_LIST;

  const channelOptions = useMemo(
    () => channels.map((channel) => channel.kanal).filter(Boolean),
    [channels],
  );

  const selectedKanal = channelOptions.includes(kanal)
    ? kanal
    : channelOptions[0] || '';

  const isOnlineChannel = (name) => {
    const found = channels.find((channel) => channel.kanal === name);
    return found ? found.isOnline === true : name.toLowerCase() !== 'offline';
  };

  const getDefaultPrice = (
    product,
    online = isOnlineChannel(selectedKanal || kanal),
  ) =>
    online
      ? product.priceOnline || product.priceOffline
      : product.priceOffline || product.priceOnline;

  const handleChannelChange = (nextChannel) => {
    setKanal(nextChannel);
    setError('');

    const nextOnline = isOnlineChannel(nextChannel);

    setRows((previous) =>
      previous.map((row) => {
        if (!row.sku) return row;

        const product = products.find((item) => item.sku === row.sku);
        if (!product) return row;

        return {
          ...row,
          hargaSatuan: getDefaultPrice(product, nextOnline),
        };
      }),
    );
  };

  const addSelectedProducts = (selectedProducts) => {
    const existingSkus = new Set(rows.map((row) => row.sku));
    const uniqueProducts = selectedProducts.filter(
      (product) => product.sku && !existingSkus.has(product.sku),
    );

    if (uniqueProducts.length === 0) {
      if (selectedProducts.length > 0) {
        setError('Semua produk yang dipilih sudah ada di nota.');
      }
      return;
    }

    const timestamp = Date.now();
    const newRows = uniqueProducts.map((product, index) => ({
      key: `${product.sku}-${timestamp}-${index}`,
      sku: product.sku,
      name: product.name,
      hargaSatuan: getDefaultPrice(product),
      qty: 1,
      diskonRp: 0,
    }));

    setRows((previous) => {
      const currentSkus = new Set(previous.map((row) => row.sku));
      return [
        ...previous,
        ...newRows.filter((row) => !currentSkus.has(row.sku)),
      ];
    });

    setError(
      uniqueProducts.length < selectedProducts.length
        ? 'Produk yang sudah ada di nota dilewati.'
        : '',
    );
  };

  const updateRow = (key, field, value) => {
    setRows((previous) =>
      previous.map((row) =>
        row.key === key ? { ...row, [field]: value } : row,
      ),
    );
    setError('');
  };

  const removeRow = (key) => {
    setRows((previous) => previous.filter((row) => row.key !== key));
    setError('');
  };

  const skuCount = useMemo(
    () => new Set(rows.filter((row) => row.sku).map((row) => row.sku)).size,
    [rows],
  );

  const grandTotal = useMemo(
    () => rows.reduce((sum, row) => sum + lineTotal(row), 0),
    [rows],
  );

  const handleConfirm = async () => {
    const validationError = validateManualNota({
      rows,
      kanal: selectedKanal,
    });

    if (validationError) {
      setError(validationError);
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      const response = await createTransaction({
        tanggal: date,
        kanal: selectedKanal,
        noNota,
        items: rows,
      });

      onSave(response);
    } catch (err) {
      setError(err.message || 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  return {
    date,
    setDate,
    kanal: selectedKanal,
    noNota,
    setNoNota,
    rows,
    products,
    channelOptions,
    loadingProducts: productsQuery.isLoading,
    productsError: productsQuery.isError,
    productsErrorMessage: productsQuery.error,
    loadingChannels: channelsQuery.isLoading,
    channelsError: channelsQuery.isError,
    channelsErrorMessage: channelsQuery.error,
    submitting,
    error,
    setError,
    skuCount,
    grandTotal,
    handleChannelChange,
    addSelectedProducts,
    updateRow,
    removeRow,
    handleConfirm,
  };
}

export default useManualNota;
