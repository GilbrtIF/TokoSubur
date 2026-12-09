import PropTypes from 'prop-types';
import { FileArchive } from 'lucide-react';
import ProcessingStatusBadge from './ProcessingStatusBadge';

const formatDate = (value) => {
  if (!value) return '-';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(date);
};

const formatFileSize = (bytes) => {
  const size = Number(bytes);

  if (!Number.isFinite(size) || size <= 0) return '0 B';

  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;

  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
};

function ProcessingRunTable({ runs, isLoading }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_2px_10px_rgb(0,0,0,0.02)]">
      <div className="border-b border-gray-100 px-5 py-4">
        <h2 className="font-semibold text-gray-900">Riwayat Processing</h2>
        <p className="mt-1 text-xs text-gray-500">
          Daftar berkas dan status pemrosesan data.
        </p>
      </div>

      <div className="space-y-3 p-3 md:hidden">
        {isLoading ? <p className="py-8 text-center text-sm text-gray-400">Memuat data processing...</p>
          : runs.length === 0 ? <div className="py-8 text-center"><FileArchive className="mx-auto mb-3 text-gray-300" size={32} /><p className="font-medium text-gray-700">Belum ada processing run</p><p className="mt-1 text-xs text-gray-400">Unggah berkas ZIP untuk memulai pemrosesan data.</p></div>
            : runs.map((run) => <article key={run.runId} className="min-w-0 rounded-xl border border-gray-100 bg-[#FAF9F6] p-3">
              <div className="flex min-w-0 items-start justify-between gap-2"><div className="min-w-0"><p className="break-words text-sm font-semibold text-gray-900">{run.sourceFilename || 'Tanpa nama berkas'}</p><p className="mt-1 break-all font-mono text-[10px] text-gray-500">{run.runId}</p></div><div className="shrink-0"><ProcessingStatusBadge status={run.status} /></div></div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-gray-200 pt-3 text-xs"><div><dt className="text-gray-500">Ukuran</dt><dd className="font-medium text-gray-800">{formatFileSize(run.sourceSizeBytes)}</dd></div><div><dt className="text-gray-500">Diunggah oleh</dt><dd className="break-words font-medium text-gray-800">{run.requestedBy || '-'}</dd></div><div><dt className="text-gray-500">Tanggal</dt><dd className="font-medium text-gray-800">{formatDate(run.createdAt)}</dd></div><div><dt className="text-gray-500">Artefak</dt><dd className="font-medium text-gray-800">{run.artifactsPersisted ? 'Tersimpan' : 'Belum tersedia'}</dd></div></dl>
            </article>)}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[850px] text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500">
            <tr>
              <th className="px-5 py-3 font-semibold">Berkas</th>
              <th className="px-5 py-3 font-semibold">Status</th>
              <th className="px-5 py-3 font-semibold">Ukuran</th>
              <th className="px-5 py-3 font-semibold">Diunggah Oleh</th>
              <th className="px-5 py-3 font-semibold">Tanggal</th>
              <th className="px-5 py-3 font-semibold">Artefak</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-gray-100">
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-5 py-12 text-center text-gray-400">
                  Memuat data processing...
                </td>
              </tr>
            )}

            {!isLoading && runs.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-12 text-center">
                  <FileArchive className="mx-auto mb-3 text-gray-300" size={32} />
                  <p className="font-medium text-gray-700">
                    Belum ada processing run
                  </p>
                  <p className="mt-1 text-xs text-gray-400">
                    Unggah berkas ZIP untuk memulai pemrosesan data.
                  </p>
                </td>
              </tr>
            )}

            {!isLoading &&
              runs.map((run) => (
                <tr key={run.runId} className="transition-colors hover:bg-gray-50/70">
                  <td className="px-5 py-4">
                    <p className="max-w-[260px] truncate font-semibold text-gray-800">
                      {run.sourceFilename || 'Tanpa nama berkas'}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-gray-400">
                      {run.runId}
                    </p>
                  </td>

                  <td className="px-5 py-4">
                    <ProcessingStatusBadge status={run.status} />
                  </td>

                  <td className="px-5 py-4 whitespace-nowrap text-gray-600">
                    {formatFileSize(run.sourceSizeBytes)}
                  </td>

                  <td className="px-5 py-4 text-gray-600">
                    {run.requestedBy || '-'}
                  </td>

                  <td className="px-5 py-4 whitespace-nowrap text-gray-600">
                    {formatDate(run.createdAt)}
                  </td>

                  <td className="px-5 py-4">
                    {run.artifactsPersisted ? (
                      <span className="text-xs font-medium text-green-700">
                        Tersimpan
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-gray-400">
                        Belum tersedia
                      </span>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

ProcessingRunTable.propTypes = {
  runs: PropTypes.arrayOf(
    PropTypes.shape({
      runId: PropTypes.string.isRequired,
      status: PropTypes.string,
      sourceFilename: PropTypes.string,
      sourceSizeBytes: PropTypes.number,
      requestedBy: PropTypes.string,
      createdAt: PropTypes.string,
      artifactsPersisted: PropTypes.bool,
    })
  ),
  isLoading: PropTypes.bool,
};

ProcessingRunTable.defaultProps = {
  runs: [],
  isLoading: false,
};

export default ProcessingRunTable;
