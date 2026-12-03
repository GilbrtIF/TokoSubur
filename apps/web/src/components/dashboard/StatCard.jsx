import PropTypes from 'prop-types';

// Kartu angka ringkas: label berwarna, nilai besar, badge perubahan, keterangan
function StatCard({ label, value, delta, note, labelClass = 'text-teal-600', noteClass = 'text-gray-400' }) {
  const up = typeof delta === 'number' && delta >= 0;
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:p-5">
      <p className={`text-[10px] font-bold uppercase tracking-wider ${labelClass}`}>{label}</p>
      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <span className="text-xl font-bold text-gray-900 md:text-2xl">{value}</span>
        {typeof delta === 'number' && (
          <span className={`text-[11px] font-semibold ${up ? 'text-emerald-600' : 'text-red-500'}`}>
            {up ? '+' : ''}{String(delta).replace('.', ',')}%
          </span>
        )}
      </div>
      <p className={`mt-1 text-[11px] ${noteClass}`}>{note}</p>
    </div>
  );
}

StatCard.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  delta: PropTypes.number,
  note: PropTypes.string.isRequired,
  labelClass: PropTypes.string,
  noteClass: PropTypes.string,
};

export default StatCard;
