import PropTypes from 'prop-types';
import { Check } from 'lucide-react';

const ITEMS = [
  { number: 1, label: 'Unggah berkas' },
  { number: 2, label: 'Cek hasil baca dan simpan' },
];

function SalesImportStepper({ step }) {
  return (
    <div className="grid grid-cols-2 gap-2 rounded-xl border border-gray-100 bg-[#FAF9F6] p-2">
      {ITEMS.map(({ number, label }) => {
        const active = step === number;
        const done = step > number;

        return (
          <div
            key={number}
            className={`flex min-w-0 items-center gap-2 rounded-lg border px-2 py-2.5 sm:gap-3 sm:px-3 ${
              active
                ? 'border-gray-200 bg-white'
                : 'border-transparent bg-transparent'
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                active
                  ? 'bg-black text-white'
                  : done
                    ? 'bg-[#C6F25E] text-black'
                    : 'bg-gray-200 text-gray-500'
              }`}
            >
              {done ? <Check size={14} /> : number}
            </span>

            <div className="min-w-0">
              <p className={`text-[10px] font-semibold uppercase tracking-wider ${active ? 'text-[#6B8E23]' : 'text-gray-400'}`}>
                {active ? `Langkah ${number} aktif` : done ? 'Selesai' : `Langkah ${number}`}
              </p>
              <p className="break-words text-[11px] leading-tight text-gray-800 sm:text-xs">{label}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

SalesImportStepper.propTypes = {
  step: PropTypes.number.isRequired,
};

export default SalesImportStepper;
