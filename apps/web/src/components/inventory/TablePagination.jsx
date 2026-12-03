import PropTypes from 'prop-types';

function buildPages(currentPage, totalPages) {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  if (currentPage <= 3) {
    return [1, 2, 3, '...', totalPages];
  }
  if (currentPage >= totalPages - 2) {
    return [1, '...', totalPages - 2, totalPages - 1, totalPages];
  }
  return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages];
}

function TablePagination({ page, limit, total, currentCount, onPageChange, label = 'SKUs' }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * limit + 1;
  const end = total === 0 ? 0 : Math.min(total, (safePage - 1) * limit + currentCount);
  const pages = buildPages(safePage, totalPages);

  return (
    <div className="mt-6 flex flex-col items-center justify-between px-2 text-sm text-gray-500 md:flex-row">
      <p>
        Showing <span className="font-medium text-gray-900">{start}-{end}</span> of{' '}
        <span className="font-medium text-gray-900">{total}</span> {label}
      </p>

      <div className="mt-4 flex items-center gap-2 md:mt-0">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="rounded-lg border border-gray-200 bg-white px-4 py-2 hover:bg-gray-50 disabled:opacity-50"
        >
          Previous
        </button>

        {pages.map((item, idx) =>
          item === '...' ? (
            <span key={`ellipsis-${idx}`} className="px-2">
              ...
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg font-medium ${
                item === safePage ? 'bg-black text-white' : 'hover:bg-gray-100'
              }`}
            >
              {item}
            </button>
          )
        )}

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="rounded-lg border border-gray-200 bg-white px-4 py-2 hover:bg-gray-50 disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}

TablePagination.propTypes = {
  page: PropTypes.number.isRequired,
  limit: PropTypes.number.isRequired,
  total: PropTypes.number.isRequired,
  currentCount: PropTypes.number.isRequired,
  onPageChange: PropTypes.func.isRequired,
  label: PropTypes.string,
};

export default TablePagination;