import { Info } from 'lucide-react';
import { COLUMN_GUIDE } from '../../../utils/salesImportUtils';

function SalesImportColumnGuide() {
  return (
    <section className="min-w-0 rounded-2xl border border-gray-100 bg-white p-3 sm:p-4">
      <div className="mb-3 flex items-center gap-2">
        <Info size={16} className="shrink-0 text-gray-400" />
        <h3 className="text-sm font-semibold text-gray-800">
          Panduan Format Kolom
        </h3>
      </div>

      <ul className="space-y-2">
        {COLUMN_GUIDE.map((column) => (
          <li key={column.name} className="min-w-0 rounded-lg bg-[#FAF9F6] px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-mono text-[11px] font-bold text-gray-800">
                {column.name}
              </span>
              <span
                className={`text-[10px] font-semibold ${
                  column.required ? 'text-red-500' : 'text-gray-400'
                }`}
              >
                {column.required ? 'WAJIB' : 'OPSIONAL'}
              </span>
            </div>
            <p className="mt-0.5 break-words text-[11px] leading-relaxed text-gray-500">
              {column.note}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default SalesImportColumnGuide;
