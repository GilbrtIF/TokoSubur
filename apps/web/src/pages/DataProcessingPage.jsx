import { useState } from 'react';
import { Upload, RefreshCw } from 'lucide-react';

import {
  useProcessingRuns,
  useProcessingRunCounts,
  useUploadProcessingRun,
} from '../hooks/useDataProcessing';

import { extractError } from '../utils/apiError';

import ProcessingStats from '../components/dataProcessing/ProcessingStats';
import ProcessingRunTable from '../components/dataProcessing/ProcessingRunTable';
import ProcessingUploadModal from '../components/dataProcessing/ProcessingUploadModal';

const PAGE_LIMIT = 10;

const STATUS_OPTIONS = [
  { value: 'all', label: 'Semua Status' },
  { value: 'processing', label: 'Sedang Diproses' },
  { value: 'needs_review', label: 'Menunggu Review' },
  { value: 'approved', label: 'Disetujui' },
  { value: 'rejected', label: 'Ditolak' },
  { value: 'importing', label: 'Sedang Diimpor' },
  { value: 'completed', label: 'Selesai' },
  { value: 'failed', label: 'Gagal' },
  { value: 'expired', label: 'Kedaluwarsa' },
];

function DataProcessingPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [successMessage, setSuccessMessage] = useState('');

  const runsQuery = useProcessingRuns({
    page,
    limit: PAGE_LIMIT,
    status: status === 'all' ? '' : status,
  });

  const countsQuery = useProcessingRunCounts();
  const uploadMutation = useUploadProcessingRun();

  const runs = runsQuery.data?.items ?? [];
  const pagination = runsQuery.data?.pagination ?? {
    page: 1,
    total: 0,
    totalPages: 0,
  };

  const totalPages = pagination.totalPages ?? 0;

  const listError = runsQuery.isError
    ? extractError(runsQuery.error, 'Gagal memuat daftar processing run.')
    : '';

  const uploadError = uploadMutation.isError
    ? extractError(uploadMutation.error, 'Upload berkas gagal.')
    : '';

  const handleOpenUpload = () => {
    uploadMutation.reset();
    setUploadProgress(0);
    setSuccessMessage('');
    setIsUploadOpen(true);
  };

  const handleUpload = (file) => {
    setSuccessMessage('');
    setUploadProgress(0);

    uploadMutation.mutate(
      {
        file,
        onUploadProgress: (event) => {
          const total = event.total ?? file.size;

          if (total > 0) {
            const percentage = Math.round((event.loaded / total) * 100);
            setUploadProgress(Math.min(percentage, 100));
          }
        },
      },
      {
        onSuccess: () => {
          setIsUploadOpen(false);
          setUploadProgress(0);
          setPage(1);
          setSuccessMessage(
            `Berkas "${file.name}" berhasil diunggah dan dikirim untuk diproses.`
          );
        },
      }
    );
  };

  const handleStatusChange = (event) => {
    setStatus(event.target.value);
    setPage(1);
  };

  const handleRefresh = () => {
    runsQuery.refetch();
    countsQuery.isError || countsQuery.isLoading
      ? undefined
      : undefined;
  };

  return (
    <div className="mx-auto w-full max-w-7xl pb-10">
      {/* Header */}
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-gray-400">
            Data Management
          </p>

          <h1 className="text-2xl font-bold text-gray-900 md:text-3xl">
            Data Processing
          </h1>

          <p className="mt-1 max-w-2xl text-sm text-gray-500">
            Kelola proses upload, pemrosesan dataset, dan hasil validasi data
            sebelum memasuki tahap review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={runsQuery.isFetching}
            className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw
              size={15}
              className={runsQuery.isFetching ? 'animate-spin' : ''}
            />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleOpenUpload}
            className="flex items-center gap-2 rounded-full bg-black px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-gray-800"
          >
            <Upload size={16} className="text-[#C6F25E]" />
            Upload Dataset
          </button>
        </div>
      </div>

      {/* Success Message */}
      {successMessage && (
        <div
          role="status"
          className="mb-5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
        >
          {successMessage}
        </div>
      )}

      {/* Statistics */}
      <ProcessingStats
        counts={countsQuery.counts}
        isLoading={countsQuery.isLoading}
      />

      {/* Filter */}
      <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-semibold text-gray-900">Daftar Processing Runs</h2>
          <p className="mt-1 text-xs text-gray-500">
            Total {Number(pagination.total ?? 0).toLocaleString('id-ID')} run
          </p>
        </div>

        <select
          value={status}
          onChange={handleStatusChange}
          className="w-full rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-700 outline-none transition focus:border-gray-400 sm:w-56"
          aria-label="Filter status processing"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {/* List Error */}
      {listError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {listError}
        </div>
      )}

      {/* Table */}
      <ProcessingRunTable
        runs={runs}
        isLoading={runsQuery.isLoading}
      />

      {/* Pagination */}
      <div className="mt-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <p className="text-xs text-gray-500">
          Halaman {pagination.page ?? page} dari {totalPages}
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || runsQuery.isFetching}
            className="rounded-full border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Sebelumnya
          </button>

          <button
            type="button"
            onClick={() =>
              setPage((current) => Math.min(totalPages, current + 1))
            }
            disabled={
              totalPages === 0 ||
              page >= totalPages ||
              runsQuery.isFetching
            }
            className="rounded-full border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      </div>

      {/* Upload Modal */}
        {isUploadOpen && (
        <ProcessingUploadModal
            isOpen={isUploadOpen}
            onClose={() => setIsUploadOpen(false)}
            onSubmit={handleUpload}
            isSubmitting={uploadMutation.isPending}
            progress={uploadProgress}
            error={uploadError}
        />
        )}
    </div>
  );
}

export default DataProcessingPage;