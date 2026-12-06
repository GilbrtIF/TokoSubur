import { ClipboardList } from 'lucide-react';

function OpnameHeader() {
  return (
    <div className="flex shrink-0 min-w-0 items-start gap-3 border-b border-gray-100 bg-white p-4 sm:p-6">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-white">
        <ClipboardList size={18} />
      </span>

      <div className="min-w-0 flex-1">
        <h2 id="opname-title" className="text-lg font-bold text-gray-900">
          Stok Opname
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-gray-500 sm:text-sm">
          Hitung stok fisik dalam dua langkah: produk jual per SKU, lalu bahan induk di gudang.
        </p>
      </div>
    </div>
  );
}

export default OpnameHeader;
