
const STREAMLIT_URL =
  'https://dashboard-brazilian-ecommerce.streamlit.app/?embed=true';

export default function StreamlitEmbed() {
  // Hanya tampil ketika React berjalan dalam mode development.
  if (!import.meta.env.DEV) {
    return null;
  }

  return (
    <section className="mb-6 min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-gray-900">
              Brazilian E-Commerce Analytics
            </h2>

            <span className="rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-semibold text-yellow-700">
              EXPERIMENTAL
            </span>
          </div>

          <p className="mt-1 text-sm text-gray-500">
            Dashboard eksternal Streamlit untuk pengujian visualisasi
            dan analisis data.
          </p>
        </div>

        <a
          href="https://dashboard-brazilian-ecommerce.streamlit.app/"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
        >
          Buka di Tab Baru
        </a>
      </div>

      <div className="w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <iframe
          title="Brazilian E-Commerce Streamlit Dashboard"
          src={STREAMLIT_URL}
          loading="lazy"
          allowFullScreen
          className="block h-[750px] w-full border-0 sm:h-[850px] lg:h-[950px]"
        />
      </div>

      <p className="text-xs text-gray-400">
        Dashboard ini hanya digunakan untuk pengujian dan belum
        terintegrasi dengan database Tokosubur.
      </p>
    </section>
  );
}
