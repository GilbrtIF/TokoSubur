import PropTypes from 'prop-types';

const inputClass =
  'mt-1 min-h-10 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-normal normal-case text-gray-800 outline-none transition focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400';

function ManualNotaInformation({
  date,
  onDateChange,
  kanal,
  channelOptions,
  onKanalChange,
  noNota,
  onNoNotaChange,
  loadingChannels,
  channelsError,
  channelsErrorMessage,
  disabled,
}) {
  return (
    <section className="grid min-w-0 grid-cols-1 gap-3 rounded-xl bg-[#FAF9F6] p-3 sm:grid-cols-2 sm:gap-4 sm:p-4 lg:grid-cols-3">
      <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        Tanggal Nota
        <input
          type="date"
          value={date}
          disabled={disabled}
          onChange={(event) => onDateChange(event.target.value)}
          className={inputClass}
        />
      </label>

      <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        Kanal Penjualan
        <select
          value={kanal}
          disabled={disabled || loadingChannels || channelOptions.length === 0}
          onChange={(event) => onKanalChange(event.target.value)}
          className={inputClass}
        >
          {loadingChannels && <option value="">Memuat kanal...</option>}
          {!loadingChannels && channelOptions.length === 0 && (
            <option value="">Kanal tidak tersedia</option>
          )}
          {channelOptions.map((channel) => (
            <option key={channel} value={channel}>
              {channel}
            </option>
          ))}
        </select>
        {channelsError && (
          <span role="alert" className="mt-1 block text-[11px] font-normal normal-case text-red-600">
            {channelsErrorMessage?.message || 'Gagal memuat kanal penjualan.'}
          </span>
        )}
      </label>

      <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500 sm:col-span-2 lg:col-span-1">
        No Nota (Opsional)
        <input
          value={noNota}
          disabled={disabled}
          onChange={(event) => onNoNotaChange(event.target.value)}
          placeholder="Otomatis jika kosong"
          className={inputClass}
        />
      </label>
    </section>
  );
}

ManualNotaInformation.propTypes = {
  date: PropTypes.string.isRequired,
  onDateChange: PropTypes.func.isRequired,
  kanal: PropTypes.string.isRequired,
  channelOptions: PropTypes.arrayOf(PropTypes.string).isRequired,
  onKanalChange: PropTypes.func.isRequired,
  noNota: PropTypes.string.isRequired,
  onNoNotaChange: PropTypes.func.isRequired,
  loadingChannels: PropTypes.bool.isRequired,
  channelsError: PropTypes.bool.isRequired,
  channelsErrorMessage: PropTypes.object,
  disabled: PropTypes.bool,
};

export default ManualNotaInformation;
