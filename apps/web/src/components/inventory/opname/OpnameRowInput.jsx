import PropTypes from 'prop-types';

const DISCREPANCY_REASONS = [
  'Rusak / Pecah',
  'Hilang / Selisih hitung',
  'Salah catat sebelumnya',
  'Kadaluarsa / Susut',
  'Belum diketahui',
];

function OpnameRowInput({ item, data, onChange }) {
  const hasPhysicalInput =
    data.physicalStock !== '' &&
    data.physicalStock !== undefined &&
    !Number.isNaN(Number(data.physicalStock));

  const systemStock = Number(item.stokSistemTampil ?? item.stokSistem ?? 0);
  const diff = hasPhysicalInput ? Number((Number(data.physicalStock) - systemStock).toFixed(4)) : 0;

  return (
    <div className="bg-white border border-gray-100 rounded-xl p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] flex flex-col gap-4">
      <div>
        <p className="font-bold text-gray-900 text-sm">{item.nama}</p>
        <p className="text-[10px] text-gray-400 uppercase tracking-wider mt-0.5">
          {item.sku} • Satuan: {item.satuanTampil || item.satuanStok}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3 items-end">
        <div>
          <p className="text-[10px] text-gray-400 mb-1">Stok Sistem</p>
          <p className="text-sm font-semibold text-gray-800">
            {systemStock} {item.satuanTampil || item.satuanStok}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-gray-400 mb-1">Selisih</p>
          <p
            className={`text-sm font-bold ${
              !hasPhysicalInput
                ? 'text-gray-400'
                : diff < 0
                  ? 'text-red-500'
                  : diff > 0
                    ? 'text-green-600'
                    : 'text-gray-500'
            }`}
          >
            {!hasPhysicalInput ? '-' : diff > 0 ? `+${diff}` : diff}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-gray-400 mb-1">Stok Fisik</p>
          <input
            type="number"
            min="0"
            step="any"
            placeholder="Kosong = skip"
            value={data.physicalStock}
            onChange={(e) => onChange(item.sku, 'physicalStock', e.target.value)}
            className="w-full bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-left outline-none focus:ring-2 focus:ring-[#C6F25E]"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[10px] text-gray-400 mb-1">Alasan Selisih</p>
          <select
            value={diff === 0 ? 'Sesuai' : data.reason}
            disabled={!hasPhysicalInput || diff === 0}
            onChange={(e) => onChange(item.sku, 'reason', e.target.value)}
            className="w-full bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-600 outline-none focus:ring-2 focus:ring-[#C6F25E] disabled:bg-gray-50 disabled:text-gray-400"
          >
            {diff === 0 ? (
              <option value="Sesuai">Sesuai (Tanpa Selisih)</option>
            ) : (
              <>
                <option value="">Pilih alasan...</option>
                {DISCREPANCY_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </>
            )}
          </select>
        </div>
        <div>
          <p className="text-[10px] text-gray-400 mb-1">Keterangan</p>
          <input
            type="text"
            placeholder="Tulis keterangan"
            value={data.notes}
            onChange={(e) => onChange(item.sku, 'notes', e.target.value)}
            className="w-full bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-xs outline-none focus:ring-2 focus:ring-[#C6F25E]"
          />
        </div>
      </div>
    </div>
  );
}

OpnameRowInput.propTypes = {
  item: PropTypes.object.isRequired,
  data: PropTypes.object.isRequired,
  onChange: PropTypes.func.isRequired,
};

export default OpnameRowInput;