import PropTypes from 'prop-types';

/**
 * Toggle mendukung dua format nilai:
 * - Default lama: SKU / PARENT
 * - Flow OpnameModal API: sku / bulk melalui skuValue dan bulkValue
 */
function OpnameToggle({
  activeType,
  onChange,
  skuValue = 'SKU',
  bulkValue = 'PARENT',
  disabled = false,
}) {
  const options = [
    { value: skuValue, number: '1', label: 'Produk Jadi per SKU' },
    { value: bulkValue, number: '2', label: 'Bahan Induk di Gudang' },
  ];

  return (
    <div className="mb-4 grid grid-cols-1 gap-2 rounded-xl border border-gray-200 bg-white p-1.5 sm:grid-cols-2">
      {options.map((option) => {
        const active = activeType === option.value;

        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={`flex min-w-0 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all sm:text-sm ${
              active
                ? 'bg-gray-900 text-white shadow-sm'
                : 'text-gray-500 hover:bg-gray-50'
            } disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] ${
                active ? 'bg-white text-black' : 'bg-gray-100 text-gray-500'
              }`}
            >
              {option.number}
            </span>
            <span className="min-w-0 text-center">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

OpnameToggle.propTypes = {
  activeType: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  skuValue: PropTypes.string,
  bulkValue: PropTypes.string,
  disabled: PropTypes.bool,
};

export default OpnameToggle;
