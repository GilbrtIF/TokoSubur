import PropTypes from 'prop-types';

// Tombol pilih satu dari beberapa opsi (contoh: Omzet / Unit terjual).
function SegmentedToggle({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 self-start rounded-full bg-gray-100 p-0.5">
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.key)}
            className={`min-h-10 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              active ? 'bg-black text-white' : 'text-gray-400 hover:text-gray-700'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

SegmentedToggle.propTypes = {
  options: PropTypes.arrayOf(
    PropTypes.shape({ key: PropTypes.string.isRequired, label: PropTypes.string.isRequired }),
  ).isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  label: PropTypes.string,
};

export default SegmentedToggle;
