import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

function HistoryHeader() {
  return (
    <div className="mb-6">
      {/* Breadcrumb */}
      <div className="mb-6 flex items-center gap-2 text-sm text-gray-500">
        <span>Workspace</span>
        <span>/</span>
        <span>Inventory</span>
        <span>/</span>
        <span className="font-medium text-gray-900">Riwayat Stok</span>
      </div>

      {/* Title & Action */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div>
          <h1 className="mb-1 text-2xl font-bold text-gray-900">Riwayat Stok</h1>
          <p className="text-sm text-gray-500">
            Melihat riwayat perubahan stok, termasuk restok, barang rusak, retur, dan hasil stok opname
          </p>
        </div>

        <Link
          to="/inventory"
          className="flex min-h-11 w-fit max-w-full items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
        >
          <ArrowLeft size={16} /> Kembali ke Manajemen Stok
        </Link>
      </div>
    </div>
  );
}

export default HistoryHeader;
