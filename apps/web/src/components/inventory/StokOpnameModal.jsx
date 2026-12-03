import { useState } from 'react';
import PropTypes from 'prop-types';
import { ClipboardList, CheckCircle2, ArrowLeft, Check } from 'lucide-react';
import Modal from '../ui/Modal';
import OpnameToggle from './opname/OpnameToggle'; 
import InventoryFilterBar from './InventoryFilterBar';
import OpnameTable from './OpnameTable'; 
import OpnameRowInput from './opname/OpnameRowInput'; 

// Data dummy sementara, pastikan ini diambil dari API/props di aplikasi nyata
const mockData = [
  { id: 1, nama: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', stokSistem: 96, satuanStok: 'sak' },
  { id: 2, nama: 'Insektisida Regent 100 mL', sku: 'PES-INS-001', stokSistem: 31, satuanStok: 'botol' },
  { id: 3, nama: 'Benih Padi Inpari-32 5 kg', sku: 'BNH-PAD-001', stokSistem: 23, satuanStok: 'pack' },
];

function StokOpnameModal({ isOpen, onClose, onSave }) {
  const [activeType, setActiveType] = useState('SKU'); 
  const [formData, setFormData] = useState({});

  const handleInputChange = (sku, field, value) => {
    setFormData((prev) => ({
      ...prev,
      [sku]: {
        ...prev[sku],
        [field]: value,
      },
    }));
  };

  const itemsWithDiff = mockData.filter((item) => {
    const data = formData[item.sku];
    if (!data || data.physicalStock === '') return false;
    return Number(data.physicalStock) !== item.stokSistem;
  }).length;

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-5xl">
      <div className="flex flex-col h-full max-h-[90vh]">
        
        {/* ================= 1. HEADER ================= */}
        <div className="p-4 md:p-8 pb-4 border-b border-gray-100 shrink-0 flex items-center gap-3">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-gray-900 flex items-center justify-center text-[#C6F25E]">
            <ClipboardList size={20} />
          </div>
          <div>
            <h2 className="text-lg md:text-xl font-bold text-gray-900">Stok Opname</h2>
            <p className="text-xs md:text-sm text-gray-500 line-clamp-2 md:line-clamp-none">
              Hitung stok fisik dalam dua langkah: produk jadi per SKU, lalu bahan induk di gudang.
            </p>
          </div>
        </div>

        {/* ================= 2. KONTEN SCROLLABLE ================= */}
        <div className="flex-1 overflow-y-auto bg-[#FAF9F6] p-4 md:p-8">
          
          {/* Toggle (Produk Jadi / Bahan Induk) - Sesuai Gambar 2 */}
          <OpnameToggle activeType={activeType} onChange={setActiveType} />

          {/* Filter Tanggal & Pencarian - Sesuai Gambar 2 */}
          <div className="mb-6">
            <InventoryFilterBar 
              dateLabel="Tanggal Hitung" 
              searchLabel="Cari Produk / SKU" 
            />
          </div>

          {/* ✅ TAMPILAN DESKTOP (Tabel) - Disembunyikan di Mobile */}
          <div className="hidden md:block bg-white rounded-xl border border-gray-100 overflow-hidden">
            <OpnameTable 
              data={mockData} 
              formData={formData} 
              onChange={handleInputChange} 
            />
          </div>

          {/* ✅ TAMPILAN MOBILE (Card List) - Disembunyikan di Desktop */}
          <div className="flex md:hidden flex-col gap-3">
            {mockData.map((item) => (
              <OpnameRowInput 
                key={item.id} 
                item={item} 
                data={formData[item.sku] || { physicalStock: '', reason: '', notes: '' }} 
                onChange={handleInputChange} 
              />
            ))}
          </div>

          {/* Summary Alert - Sesuai Gambar 2 */}
          <div className="mt-6 bg-[#F4F9E8] border border-[#C6F25E]/30 rounded-xl p-4 flex items-start gap-3">
            <CheckCircle2 className="text-[#6B8E23] mt-0.5 shrink-0" size={18} />
            <div>
              <p className="text-sm font-semibold text-[#4A5D23]">
                {itemsWithDiff} Produk mempunyai selisih
              </p>
              <p className="text-xs text-[#6B8E23] mt-0.5">
                Saat disimpan, stok sistem per SKU disesuaikan dengan stok fisik. Bahan induk yang belum dipecah dihitung di langkah 2.
              </p>
            </div>
          </div>

        </div>

        {/* ================= 3. FOOTER ACTIONS ================= */}
        {/* flex-col-reverse membuat tombol simpan (hitam) di atas, kembali (putih) di bawah pada mobile */}
        <div className="p-4 md:p-6 border-t border-gray-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-3 shrink-0 bg-white">
          
          <button 
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-3 sm:py-2.5 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-full hover:bg-gray-50 transition-colors flex items-center justify-center gap-2"
          >
            <ArrowLeft size={16} />
            <span>Kembali ke Manajemen Stok</span>
          </button>
          
          <button 
            onClick={() => onSave(formData)}
            className="w-full sm:w-auto px-6 py-3 sm:py-2.5 text-sm font-semibold text-white bg-black rounded-full hover:bg-gray-800 transition-colors flex items-center justify-center gap-2"
          >
            <span>Simpan dan Sesuaikan Stok</span>
            <Check size={16} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
          </button>
          
        </div>

      </div>
    </Modal>
  );
}

StokOpnameModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default StokOpnameModal;