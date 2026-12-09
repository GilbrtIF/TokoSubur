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
    <div className="mt-6 flex min-w-0 flex-col items-center justify-between gap-3 px-1 text-sm text-gray-500 sm:px-2 md:flex-row">
      <p>
        Showing <span className="font-medium text-gray-900">{start}-{end}</span> of{' '}
        <span className="font-medium text-gray-900">{total}</span> {label}
      </p>

      <div className="flex max-w-full items-center gap-2">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Halaman sebelumnya"
          className="min-h-11 rounded-lg border border-gray-200 bg-white px-3 py-2 hover:bg-gray-50 disabled:opacity-50"
        >
          <span className="sm:hidden">‹</span><span className="hidden sm:inline">Previous</span>
        </button>

        <span className="min-w-16 text-center text-xs sm:hidden">{safePage} / {totalPages}</span>
        <div className="hidden items-center gap-1 sm:flex">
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
              className={`flex h-10 min-w-10 items-center justify-center rounded-lg font-medium ${
                item === safePage ? 'bg-black text-white' : 'hover:bg-gray-100'
              }`}
            >
              {item}
            </button>
          )
        )}
        </div>

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Halaman berikutnya"
          className="min-h-11 rounded-lg border border-gray-200 bg-white px-3 py-2 hover:bg-gray-50 disabled:opacity-50"
        >
          <span className="sm:hidden">›</span><span className="hidden sm:inline">Next</span>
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
