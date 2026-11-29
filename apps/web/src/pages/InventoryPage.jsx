import { useState } from 'react';
import InventoryHeader from '../components/inventory/InventoryHeader';
import SummaryCard from '../components/inventory/SummaryCard';
import InventoryToolbar from '../components/inventory/InventoryToolbar';
import InventoryTable from '../components/inventory/InventoryTable';
import TablePagination from '../components/inventory/TablePagination';
import ManualStockModal from '../components/inventory/ManualStockModal';
import OpnameModal from '../components/inventory/OpnameModal';
import { useInventory } from '../hooks/useInventory';
import { mockInventoryData } from '../utils/mockInventory';

function InventoryPage() {
  const { data, searchQuery, setSearchQuery, activeFilter, setActiveFilter } = useInventory();
  const [isStockModalOpen, setIsStockModalOpen] = useState(false);
  const [stockModalTab, setStockModalTab] = useState('import');
  const [isOpnameOpen, setIsOpnameOpen] = useState(false);

  const handleOpenImport = () => {
    setStockModalTab('import');
    setIsStockModalOpen(true);
  };

  const handleOpenManual = () => {
    setStockModalTab('manual');
    setIsStockModalOpen(true);
  };

  const handleStockSuccess = (result) => {
    console.log('Stok tersimpan:', result);
    // kalau di useInventory ada fungsireload, panggil di sini
  };

  return (
    <div className="w-full">
      <InventoryHeader
        onImportClick={handleOpenImport}
        onManualStockClick={handleOpenManual}
        onOpnameClick={() => setIsOpnameOpen(true)}
      />

      {/* Grid 2 kolom untuk Mobile, 4 kolom untuk Desktop */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 mb-6">
        <SummaryCard title="Total SKU Aktif" value="48" />
        <SummaryCard title="Total SKU Selisih Opname" value="3" valueColor="text-purple-600" />
        <SummaryCard title="Prediksi SKU untuk Restock" value="22" />
        <SummaryCard title="Total SKU Kritis" value="18" valueColor="text-red-500" />
      </div>

      <InventoryToolbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
      />

      <InventoryTable data={data} />

      <TablePagination />

      <ManualStockModal
        key={stockModalTab}
        isOpen={isStockModalOpen}
        initialTab={stockModalTab}
        products={data}
        onClose={() => setIsStockModalOpen(false)}
        onSuccess={handleStockSuccess}
      />

      <OpnameModal
        isOpen={isOpnameOpen}
        onClose={() => setIsOpnameOpen(false)}
        products={mockInventoryData}
      />
    </div>
  );
}

export default InventoryPage;