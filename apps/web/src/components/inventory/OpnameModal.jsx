import PropTypes from 'prop-types';
import useOpname from '../../hooks/useOpname';
import OpnameHeader from './opname/OpnameHeader';
import OpnameToggle from './opname/OpnameToggle';
import OpnameFilters from './opname/OpnameFilters';
import OpnameStepContent from './opname/OpnameStepContent';
import OpnameSummary from './opname/OpnameSummary';
import OpnameFooter from './opname/OpnameFooter';

function OpnameBody({ onClose, onSuccess }) {
  const opname = useOpname({ onClose, onSuccess });

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-hidden bg-black/40 p-2 sm:p-4">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Tutup modal stok opname"
        disabled={opname.saving}
        onClick={onClose}
        className="absolute inset-0 z-0 h-full w-full cursor-default bg-transparent disabled:pointer-events-none"
      />

      {/* Modal */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="opname-title"
        className="relative z-10 flex min-h-0 max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      >
        <OpnameHeader />

        {/* Hanya area konten ini yang dapat di-scroll. */}
        <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain bg-white p-3 sm:space-y-5 sm:p-6">
          <OpnameToggle
            activeType={opname.step}
            onChange={opname.switchStep}
            skuValue="sku"
            bulkValue="bulk"
            disabled={opname.saving}
          />

          <OpnameFilters
            date={opname.date}
            onDateChange={opname.setDate}
            search={opname.search}
            onSearchChange={opname.setSearch}
            current={opname.current}
            disabled={opname.saving}
          />

          <OpnameStepContent
            isLoading={opname.isLoadingSheet}
            query={opname.activeQuery}
            label={opname.current.tableLabel}
            items={opname.visible}
            values={opname.values[opname.step]}
            onChange={opname.handleChange}
          />

          <OpnameSummary
            diffCount={opname.diffCount}
            step={opname.step}
            error={opname.error}
          />
        </div>

        <OpnameFooter
          onClose={onClose}
          onSave={opname.handleSave}
          saving={opname.saving}
          isLoading={opname.isLoadingSheet}
        />
      </div>
    </div>
  );
}

OpnameBody.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

function OpnameModal({ isOpen, onClose, onSuccess }) {
  if (!isOpen) return null;

  return <OpnameBody onClose={onClose} onSuccess={onSuccess} />;
}

OpnameModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

export default OpnameModal;
