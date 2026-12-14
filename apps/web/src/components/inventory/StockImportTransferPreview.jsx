import PropTypes from 'prop-types';

const STATUS = {
  valid: { label: 'Valid', className: 'bg-green-50 text-green-700' },
  invalid: { label: 'Tidak valid', className: 'bg-red-50 text-red-700' },
  duplicate: { label: 'Duplikat', className: 'bg-gray-100 text-gray-600' },
  conflict: { label: 'Konflik', className: 'bg-amber-50 text-amber-800' },
};

const display = (value) => (value === null || value === undefined || value === '' ? '—' : String(value));
const issueText = (issue) => (typeof issue === 'string' ? issue : issue?.message || 'Perlu diperiksa');
const number = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 }) : '—';

function Operation({ operation }) {
  const values = operation.values || {};
  const movements = Array.isArray(operation.movements) ? operation.movements : [];
  const status = STATUS[operation.status] || STATUS.invalid;
  const isSplit = operation.operationType === 'SPLIT';
  const outgoing = movements.filter((movement) => movement.qty < 0);
  const incoming = movements.find((movement) => movement.qty > 0);
  const factor = isSplit && incoming && Number(incoming.qty) > 0
    ? Math.abs(Number(outgoing[0]?.qty || 0)) / Number(incoming.qty) : null;
  const count = isSplit ? values.jumlah_kemasan : values.jumlah_paket;
  const issueGroups = [
    ['Error', operation.errors, 'text-red-700'],
    ['Peringatan', operation.warnings, 'text-amber-700'],
    ['Saran', operation.suggestions, 'text-blue-700'],
  ];

  return (
    <details className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 open:border-gray-300">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs marker:hidden">
        <span className="min-w-0 font-semibold text-gray-900">
          Baris {display(operation.source?.rowNumber)} · {display(values.tanggal)} ·{' '}
          <span className="break-all font-mono">{isSplit
            ? `${display(values.sku_induk)} → ${display(values.sku_hasil)}`
            : display(values.sku_paket)}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2 py-1 font-semibold ${status.className}`}>
          {status.label}
        </span>
      </summary>

      <div className="mt-3 space-y-3 border-t border-gray-100 pt-3 text-xs text-gray-700">
        <div className="grid gap-2 sm:grid-cols-2">
          <p>{isSplit ? 'Jumlah kemasan' : 'Jumlah paket'}: <strong>{display(count)}</strong></p>
          {isSplit ? (
            <>
              <p>Faktor konversi: <strong>{factor === null ? '—' : number(factor)}</strong></p>
              <p>Bahan induk dipakai: <strong>{outgoing[0] ? number(Math.abs(outgoing[0].qty)) : '—'}</strong></p>
            </>
          ) : <>
            {values.nama_paket && <p>Nama paket: <strong>{values.nama_paket}</strong></p>}
            {outgoing.map((movement) => (
            <p key={`${movement.sku}-${movement.jenis}`} className="break-all">
              Komponen {movement.sku}: <strong>{number(Math.abs(movement.qty))}</strong> total
              {Number(count) > 0 && ` · ${number(Math.abs(movement.qty) / Number(count))} per paket`}
            </p>
            ))}
          </>}
        </div>

        {operation.reason && <p className="rounded-lg bg-amber-50 p-2 text-amber-900">{operation.reason}</p>}
        {issueGroups.map(([label, issues, className]) => Array.isArray(issues) && issues.length > 0 && (
          <div key={label} className={className}>
            <p className="font-semibold">{label}</p>
            <ul className="list-inside list-disc">
              {issues.map((issue, index) => <li key={`${label}-${index}`}>{issueText(issue)}</li>)}
            </ul>
          </div>
        ))}

        {movements.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-gray-100">
            <table className="w-full min-w-[420px] text-left text-xs">
              <thead className="bg-[#FAF9F6] text-gray-500">
                <tr><th className="p-2">Mutasi</th><th className="p-2">SKU</th><th className="p-2 text-right">Qty</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {movements.map((movement, index) => (
                  <tr key={`${movement.jenis}-${movement.sku}-${index}`}>
                    <td className="p-2 font-mono">{movement.jenis}</td>
                    <td className="break-all p-2 font-mono">{movement.sku}</td>
                    <td className="p-2 text-right font-semibold">{number(movement.qty)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}

Operation.propTypes = { operation: PropTypes.object.isRequired };

function StockImportTransferPreview({ preview }) {
  const sections = [
    { title: 'Pemecahan', summary: preview.transfer.split, rows: preview.transfer.splitRows },
    { title: 'Rakit Paket', summary: preview.transfer.assembly, rows: preview.transfer.assemblyRows },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          { title: 'Masuk Keluar', summary: preview.legacy },
          ...sections,
        ].map(({ title, summary }) => (
          <div key={title} className="min-w-0 rounded-xl border border-gray-100 bg-[#FAF9F6] p-3 text-xs">
            <p className="font-bold text-gray-900">{title}</p>
            <p className="mt-1 text-gray-600">{summary.total} baris sumber · {summary.valid} valid · {summary.movements} mutasi</p>
            <p className="text-gray-500">{summary.duplicate} duplikat · {summary.invalid} tidak valid
              {summary.conflict > 0 && ` · ${summary.conflict} konflik`}</p>
          </div>
        ))}
      </div>
      {sections.map(({ title, rows }) => (
        <section key={title} className="space-y-2" aria-label={`Operasi ${title}`}>
          <h3 className="text-sm font-bold text-gray-900">Operasi {title}</h3>
          {rows.length === 0 ? (
            <p className="rounded-xl border border-gray-100 p-3 text-xs text-gray-500">Tidak ada baris pada sheet ini.</p>
          ) : rows.map((operation, index) => (
            <Operation key={`${title}-${operation.source?.rowNumber}-${index}`} operation={operation} />
          ))}
        </section>
      ))}
    </div>
  );
}

StockImportTransferPreview.propTypes = { preview: PropTypes.object.isRequired };

export default StockImportTransferPreview;
