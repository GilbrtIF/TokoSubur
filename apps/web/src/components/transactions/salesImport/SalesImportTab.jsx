import PropTypes from 'prop-types';
import useSalesImport from '../../../hooks/useSalesImport';
import SalesImportStepper from './SalesImportStepper';
import SalesImportUploadPanel from './SalesImportUploadPanel';
import SalesImportColumnGuide from './SalesImportColumnGuide';
import SalesImportPreviewSummary from './SalesImportPreviewSummary';
import SalesImportPreviewTable from './SalesImportPreviewTable';
import SalesImportFooter from './SalesImportFooter';

function SalesImportTab({ onClose, onSave }) {
  const salesImport = useSalesImport({ onSave });

  const {
    inputRef,
    step,
    file,
    preview,
    error,
    loading,
    dragging,
    channels,
    kanal,
    setKanal,
    month,
    setMonth,
    setDragging,
    chooseFile,
    removeFile,
    goPreview,
    handleSave,
    backToUpload,
  } = salesImport;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Scrollable content; header and footer remain outside this area. */}
      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain p-3 sm:space-y-5 sm:p-6">
        <SalesImportStepper step={step} />

        {step === 1 && (
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <SalesImportUploadPanel
              inputRef={inputRef}
              file={file}
              loading={loading}
              dragging={dragging}
              onDraggingChange={setDragging}
              onChooseFile={chooseFile}
              onRemoveFile={removeFile}
              channels={channels}
              kanal={kanal}
              onKanalChange={setKanal}
              month={month}
              onMonthChange={setMonth}
            />

            <SalesImportColumnGuide />
          </div>
        )}

        {step === 2 && preview && file && (
          <div className="min-w-0 space-y-4">
            <SalesImportPreviewSummary file={file} preview={preview} />
            <SalesImportPreviewTable rows={preview.rows || []} />
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold leading-relaxed text-red-700"
          >
            {error}
          </p>
        )}
      </div>

      <SalesImportFooter
        step={step}
        file={file}
        preview={preview}
        loading={loading}
        onClose={onClose}
        onBackToUpload={backToUpload}
        onGoPreview={goPreview}
        onSave={handleSave}
      />
    </div>
  );
}

SalesImportTab.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default SalesImportTab;
