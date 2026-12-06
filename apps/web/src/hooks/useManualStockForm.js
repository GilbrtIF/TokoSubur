import { useMemo, useState } from 'react';
import {
  getErrorMessage,
  saveManualStock,
} from '../services/stockImportService';
import {
  getRepackChildren,
  validateManualStockRows,
} from '../utils/manualStockUtils';

export default function useManualStockForm({
  date,
  rows,
  setRows,
  products,
  onClose,
  onSuccess,
}) {
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return rows.filter((row) =>
      `${row.name ?? ''} ${row.sku ?? ''}`.toLowerCase().includes(keyword),
    );
  }, [rows, search]);

  const updateRow = (rowId, key, value) => {
    setRows((previous) =>
      previous.map((row) =>
        row.rowId === rowId ? { ...row, [key]: value } : row,
      ),
    );
  };

  const addRepack = (rowId) => {
    setRows((previous) =>
      previous.map((row) =>
        row.rowId === rowId
          ? {
              ...row,
              repacks: [
                ...(row.repacks || []),
                {
                  repackId: `rep-${Date.now()}-${(row.repacks || []).length}`,
                  sku: '',
                  name: '',
                  qty: 1,
                },
              ],
            }
          : row,
      ),
    );
  };

  const updateRepack = (rowId, repackId, patch) => {
    setRows((previous) =>
      previous.map((row) =>
        row.rowId === rowId
          ? {
              ...row,
              repacks: (row.repacks || []).map((child) =>
                child.repackId === repackId ? { ...child, ...patch } : child,
              ),
            }
          : row,
      ),
    );
  };

  const removeRepack = (rowId, repackId) => {
    setRows((previous) =>
      previous.map((row) =>
        row.rowId === rowId
          ? {
              ...row,
              repacks: (row.repacks || []).filter(
                (child) => child.repackId !== repackId,
              ),
            }
          : row,
      ),
    );
  };

  const removeRow = (rowId) => {
    setRows((previous) => previous.filter((row) => row.rowId !== rowId));
  };

  const skuCount = new Set(rows.map((row) => row.sku)).size;
  const repackCount = rows.reduce(
    (sum, row) => sum + (row.repacks?.length || 0),
    0,
  );

  const handleConfirm = async () => {
    const validationMessage = validateManualStockRows({
      date,
      rows,
      products,
    });

    if (validationMessage) {
      setError(validationMessage);
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      // Existing API integration and payload are intentionally unchanged.
      const result = await saveManualStock({ date, items: rows });
      onSuccess?.(result);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return {
    search,
    setSearch,
    visible,
    error,
    submitting,
    skuCount,
    repackCount,
    updateRow,
    addRepack,
    updateRepack,
    removeRepack,
    removeRow,
    getRepackChildren: (parentSku) => getRepackChildren(products, parentSku),
    handleConfirm,
  };
}
