import { useState } from 'react';
import { PenLine, Upload } from 'lucide-react';
import TransactionsTable from '../components/transactions/TransactionsTable';
import TransactionModal from '../components/transactions/TransactionModal';
import { mockTransactions } from '../utils/mockTransactions';

function TransactionsPage() {
  const [transactions, setTransactions] = useState(mockTransactions);
  // null = modal tertutup, 'manual' atau 'import' = tab yang dibuka
  const [modalTab, setModalTab] = useState(null);

  const updatedAt = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  // Transaksi baru (dari Input Manual atau Import File) masuk paling atas
  const handleSave = (rows) => {
    const withIds = rows.map((r, i) => ({ ...r, id: r.id || `${Date.now()}-${i}` }));
    setTransactions((prev) => [...withIds, ...prev]);
    setModalTab(null);
  };

  return (
    <div className="w-full">
      <div className="mb-4 flex items-center gap-2 text-sm text-gray-500">
        <span>Workspace</span>
        <span>/</span>
        <span className="font-medium text-gray-900">Transactions</span>
      </div>

      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <span className="flex w-fit items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm">
          <span className="h-2 w-2 rounded-full bg-green-500" /> Last updated: Today {updatedAt}
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setModalTab('manual')}
            className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <PenLine size={16} /> Input Nota Manual
          </button>
          <button
            type="button"
            onClick={() => setModalTab('import')}
            className="flex items-center gap-2 rounded-lg bg-[#C6F25E] px-4 py-2 text-sm font-medium text-black hover:bg-[#b5e04c]"
          >
            <Upload size={16} /> Import Sales Report
          </button>
        </div>
      </div>

      <TransactionsTable transactions={transactions} />

      {modalTab && (
        <TransactionModal initialTab={modalTab} onClose={() => setModalTab(null)} onSave={handleSave} />
      )}
    </div>
  );
}

export default TransactionsPage;
