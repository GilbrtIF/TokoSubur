import PropTypes from 'prop-types';
import OpnameStepTable from '../OpnameStepTable';

function OpnameStepContent({
  isLoading,
  query,
  label,
  items,
  values,
  onChange,
}) {
  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-200 border-b-gray-900" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-600">
        <p className="font-semibold">Gagal memuat lembar kerja opname</p>
        <p className="mt-1 break-words">{query.error?.message || 'Terjadi kesalahan.'}</p>
        <button
          type="button"
          onClick={() => query.refetch()}
          className="mt-3 rounded-full border border-red-300 px-4 py-2 text-xs font-medium hover:bg-red-100"
        >
          Coba lagi
        </button>
      </div>
    );
  }

  return (
    <OpnameStepTable
      label={label}
      items={items}
      values={values}
      onChange={onChange}
    />
  );
}

OpnameStepContent.propTypes = {
  isLoading: PropTypes.bool.isRequired,
  query: PropTypes.shape({
    isError: PropTypes.bool,
    error: PropTypes.object,
    refetch: PropTypes.func,
  }).isRequired,
  label: PropTypes.string.isRequired,
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
  values: PropTypes.object.isRequired,
  onChange: PropTypes.func.isRequired,
};

export default OpnameStepContent;
