import PropTypes from 'prop-types';

function HistoryTable({ items }) {
  return (
    <div className="w-full min-w-0 pb-4">
      <div className="space-y-2 bg-[#FAF9F6] p-3 md:hidden">
        {items.map((item) => <article key={item.id} className="min-w-0 rounded-xl border border-gray-100 bg-white p-3 text-xs">
          <p className="break-words font-semibold text-gray-900">{item.name}</p><p className="mt-0.5 break-all text-[10px] uppercase tracking-wide text-gray-400">{item.sku}</p>
          <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-gray-100 pt-3"><div><dt className="text-gray-500">Stok sistem</dt><dd className="font-semibold text-gray-900">{item.systemStock}</dd></div><div><dt className="text-gray-500">Stok fisik</dt><dd className="font-semibold text-gray-900">{item.physicalStock}</dd></div><div><dt className="text-gray-500">Selisih</dt><dd className={`font-semibold ${item.diff < 0 ? 'text-red-500' : item.diff > 0 ? 'text-green-600' : 'text-gray-500'}`}>{item.diff > 0 ? `+${item.diff}` : item.diff}</dd></div></dl>
          {item.reason && <p className="mt-3 break-words text-gray-600"><span className="font-medium text-gray-800">Alasan:</span> {item.reason}</p>}
          {item.notes && <p className="mt-1 break-words text-gray-600"><span className="font-medium text-gray-800">Keterangan:</span> {item.notes}</p>}
        </article>)}
      </div>
      <div className="hidden overflow-x-auto md:block">
      <table className="w-full text-left text-sm text-gray-600">
        <thead className="bg-white text-[11px] uppercase text-gray-400 font-semibold border-b border-gray-100">
          <tr>
            <th className="px-6 py-3 w-1/3">Produk</th>
            <th className="px-4 py-3 text-center">Stok Sistem</th>
            <th className="px-4 py-3 text-center">Stok Fisik</th>
            <th className="px-4 py-3 text-center">Selisih</th>
            <th className="px-4 py-3">Alasan selisih</th>
            <th className="px-6 py-3">Keterangan</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50 bg-[#FAF9F6]">
          {items.map((item) => (
            <tr key={item.id} className="hover:bg-gray-100/50">
              <td className="px-6 py-4">
                <p className="font-semibold text-gray-900">{item.name}</p>
                <p className="text-[10px] text-gray-400 uppercase tracking-wider">{item.sku}</p>
              </td>
              <td className="px-4 py-4 text-center">{item.systemStock}</td>
              <td className="px-4 py-4 text-center">{item.physicalStock}</td>
              <td className={`px-4 py-4 text-center font-bold ${
                item.diff < 0 ? 'text-red-500' : item.diff > 0 ? 'text-green-600' : 'text-gray-400'
              }`}>
                {item.diff > 0 ? `+${item.diff}` : item.diff}
              </td>
              <td className="px-4 py-4 text-gray-500">{item.reason}</td>
              <td className="px-6 py-4 text-gray-500 text-xs">{item.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

HistoryTable.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default HistoryTable;
