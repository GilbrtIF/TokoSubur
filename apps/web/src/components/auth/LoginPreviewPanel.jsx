import { MoreHorizontal, ChevronDown, Sparkles } from 'lucide-react';

const RESTOCK_ROWS = [
  {
    sku: 'DLMT',
    name: 'Kapur Dolomite 50kg',
    prediksi: '305 Unit',
    stok: '350',
    status: 'Aman',
    badgeClass: 'bg-[#E8F7EF] text-[#29946A]',
    dotClass: 'bg-[#84CC16]',
  },
  {
    sku: 'KCL',
    name: 'KCL Curah Pertanian',
    prediksi: '248 Unit',
    stok: '100',
    status: 'Restok',
    badgeClass: 'bg-[#FEF3C7] text-[#B45309]',
    dotClass: 'bg-[#FACC15]',
  },
  {
    sku: 'UREA',
    name: 'Urea Curah Subur',
    prediksi: '181 Unit',
    stok: '12',
    status: 'Kritis',
    badgeClass: 'bg-[#FDECEF] text-[#D34255]',
    dotClass: 'bg-[#F97316]',
  },
  {
    sku: 'NPKMGRW',
    name: 'NPK Mutiara Grower',
    prediksi: '142 Unit',
    stok: '160',
    status: 'Aman',
    badgeClass: 'bg-[#E8F7EF] text-[#29946A]',
    dotClass: 'bg-[#84CC16]',
  },
  {
    sku: 'ANTRCL500',
    name: 'Antracol 70 WP 500g',
    prediksi: '89 Unit',
    stok: '24',
    status: 'Waspada',
    badgeClass: 'bg-[#FEF3C7] text-[#B45309]',
    dotClass: 'bg-[#FACC15]',
  },
];

const CHANNEL_BARS = [
  { label: 'Off', height: '82%', active: true },
  { label: 'Shp', height: '58%', active: false },
  { label: 'Tkp', height: '42%', active: false },
  { label: 'Tkt', height: '30%', active: false },
];

const STOCK_LEGEND = [
  { label: 'Stok Aman', value: '138 SKU', color: '#84CC16' },
  { label: 'Waspada', value: '31 SKU', color: '#FACC15' },
  { label: 'Kritis & Restok', value: '17 SKU', color: '#F97316' },
];

function LoginPreviewPanel() {
  return (
    <section
      aria-label="Pratinjau Dashboard SuburOnline"
      className="relative flex h-full w-full flex-col justify-center overflow-hidden rounded-[28px] bg-[#141411] px-8 py-10 text-white xl:px-12 xl:py-12"
    >
      {/* Latar geometris halus meniru pola panel kanan referensi dengan aksen SuburOnline */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#C6F25E]/12 blur-3xl" />
        <div className="absolute -bottom-28 -left-24 h-80 w-80 rounded-full bg-[#84CC16]/10 blur-3xl" />
        <svg
          className="absolute inset-0 h-full w-full opacity-[0.06]"
          viewBox="0 0 600 760"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
        >
          <rect x="30" y="30" width="240" height="320" rx="28" fill="#FFFFFF" />
          <rect x="330" y="-20" width="250" height="380" rx="28" fill="#C6F25E" />
          <rect x="20" y="420" width="270" height="340" rx="28" fill="#C6F25E" />
          <rect x="340" y="420" width="250" height="340" rx="28" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Konten utama panel kanan */}
      <div className="relative z-10 mx-auto w-full max-w-[540px]">
        {/* Judul & Subjudul persis struktur referensi */}
        <div className="mb-8 max-w-[460px]">
          <h2 className="text-[30px] font-semibold leading-[1.18] tracking-tight text-white xl:text-[34px]">
            Kelola stok dan prediksi toko pertanian lebih mudah.
          </h2>
          <p className="mt-3 text-[13px] leading-relaxed text-[#A8A69E] xl:text-sm">
            Masuk untuk mengakses dashboard SuburOnline, prediksi permintaan N-HiTS,
            dan asisten AI rekomendasi restok.
          </p>
        </div>

        {/* Mockup Dashboard utama + kartu donut melayang di sisi kanan */}
        <div className="relative pb-3 pr-2 xl:pr-6">
          {/* Kartu Dashboard Utama */}
          <div className="w-[93%] rounded-[20px] border border-white/15 bg-white p-3.5 text-[#171717] shadow-[0_24px_60px_rgba(0,0,0,0.42)]">
            {/* Baris atas: 3 kolom (KPI bertumpuk, Tren Prediksi N-HiTS, Omzet per Kanal) */}
            <div className="grid grid-cols-12 gap-2.5">
              {/* Kolom 1: 2 Kartu KPI Bertumpuk */}
              <div className="col-span-4 flex flex-col gap-2.5">
                {/* Kartu Highlight (warna dominan SuburOnline: hitam + aksen lime) */}
                <div className="rounded-xl bg-[#141411] p-3 text-white shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-medium text-[#C8C6BE]">
                      Omzet Bulan Ini
                    </span>
                    <Sparkles className="h-3 w-3 text-[#C6F25E]" />
                  </div>
                  <p className="mt-0.5 text-[7.5px] text-[#8E8C84]">
                    Akumulasi semua kanal
                  </p>
                  <p className="mt-2.5 text-[15px] font-bold tracking-tight text-white xl:text-[16px]">
                    Rp 148,5 Jt
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="rounded-full bg-[#C6F25E] px-1.5 py-0.5 text-[7.5px] font-bold text-[#141411]">
                      +14,2%
                    </span>
                    <span className="truncate text-[7px] text-[#A8A69E]">
                      vs bulan lalu
                    </span>
                  </div>
                </div>

                {/* Kartu KPI Kedua (putih) */}
                <div className="rounded-xl border border-[#ECEBE7] bg-[#FAF9F6] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-semibold text-[#171717]">
                      Unit Terjual
                    </span>
                    <MoreHorizontal className="h-3 w-3 text-[#A09E96]" />
                  </div>
                  <p className="mt-0.5 text-[7.5px] text-[#89877F]">
                    Offline &amp; Marketplace
                  </p>
                  <p className="mt-2 text-[15px] font-bold tracking-tight text-[#171717] xl:text-[16px]">
                    4.025
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="rounded-full bg-[#E8F7EF] px-1.5 py-0.5 text-[7.5px] font-semibold text-[#29946A]">
                      +8,6%
                    </span>
                    <span className="truncate text-[7px] text-[#89877F]">
                      186 SKU aktif
                    </span>
                  </div>
                </div>
              </div>

              {/* Kolom 2: Kartu Grafik Garis / Area (Prediksi N-HiTS) */}
              <div className="col-span-4 flex flex-col justify-between rounded-xl border border-[#ECEBE7] bg-white p-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-semibold text-[#171717]">
                      Prediksi N-HiTS
                    </span>
                    <MoreHorizontal className="h-3 w-3 text-[#A09E96]" />
                  </div>
                  <p className="mt-0.5 text-[7.5px] text-[#89877F]">
                    Kebutuhan 30 hari ke depan
                  </p>
                  <p className="mt-2 text-[14px] font-bold tracking-tight text-[#171717] xl:text-[15px]">
                    3.870 Unit
                  </p>
                </div>

                {/* Mini Area Chart SVG warna SuburOnline (#C7EF59 + #20201D) */}
                <div className="my-2">
                  <svg
                    viewBox="0 0 140 58"
                    className="h-[54px] w-full overflow-visible"
                    fill="none"
                  >
                    <defs>
                      <linearGradient id="loginAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#C7EF59" stopOpacity="0.65" />
                        <stop offset="100%" stopColor="#C7EF59" stopOpacity="0.04" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M2 46 C 18 42, 24 22, 38 25 C 52 28, 60 40, 74 34 C 88 28, 96 14, 112 18 C 124 21, 130 12, 138 10 L 138 56 L 2 56 Z"
                      fill="url(#loginAreaGrad)"
                    />
                    <path
                      d="M2 46 C 18 42, 24 22, 38 25 C 52 28, 60 40, 74 34 C 88 28, 96 14, 112 18 C 124 21, 130 12, 138 10"
                      stroke="#20201D"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="112"
                      cy="18"
                      r="3"
                      fill="#C6F25E"
                      stroke="#141411"
                      strokeWidth="1.5"
                    />
                  </svg>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-[#E8F7EF] px-1.5 py-0.5 text-[7.5px] font-semibold text-[#29946A]">
                    ONNX
                  </span>
                  <span className="truncate text-[7px] text-[#89877F]">
                    Sinkronisasi otomatis
                  </span>
                </div>
              </div>

              {/* Kolom 3: Kartu Bar Vertikal (Omzet per Kanal) */}
              <div className="col-span-4 flex flex-col justify-between rounded-xl border border-[#ECEBE7] bg-white p-3">
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[9px] font-semibold text-[#171717]">
                      Omzet Kanal
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[#ECEBE7] px-1.5 py-0.5 text-[7px] text-[#68665F]">
                      Bulanan
                      <ChevronDown className="h-2 w-2" />
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[7.5px] text-[#89877F]">
                    Offline &amp; Marketplace
                  </p>
                </div>

                {/* Capsule bars matching reference */}
                <div className="mt-3 flex h-[92px] items-end justify-between gap-2 px-1">
                  {CHANNEL_BARS.map((bar) => (
                    <div
                      key={bar.label}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                    >
                      <div className="flex h-full w-full items-end rounded-full bg-[#F3F2EE] p-0.5">
                        <div
                          className={`w-full rounded-full ${
                            bar.active ? 'bg-[#141411]' : 'bg-[#D7F45E]'
                          }`}
                          style={{ height: bar.height }}
                        />
                      </div>
                      <span className="text-[7px] font-medium text-[#89877F]">
                        {bar.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Baris bawah: Tabel Prediksi & Rekomendasi Restok */}
            <div className="mt-2.5 rounded-xl border border-[#ECEBE7] bg-white p-3">
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <p className="text-[9.5px] font-semibold text-[#171717]">
                    Prediksi &amp; Rekomendasi Restok
                  </p>
                  <p className="text-[7.5px] text-[#89877F]">
                    Prioritas persediaan dari model N-HiTS dan stok terkini
                  </p>
                </div>
                <span className="rounded-full bg-[#FAF9F6] px-2 py-0.5 text-[7.5px] font-medium text-[#68665F]">
                  Live Sync
                </span>
              </div>

              <div className="overflow-hidden">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#F0EFEC] text-[7.5px] font-semibold uppercase tracking-wide text-[#9B9991]">
                      <th className="py-1.5 pr-2">SKU</th>
                      <th className="py-1.5 pr-2">Nama Produk</th>
                      <th className="py-1.5 pr-2">Prediksi</th>
                      <th className="py-1.5 pr-2 text-right">Stok</th>
                      <th className="py-1.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4F3F0] text-[8px]">
                    {RESTOCK_ROWS.map((row) => (
                      <tr key={row.sku}>
                        <td className="py-1.5 pr-2 font-mono font-semibold text-[#171717]">
                          {row.sku}
                        </td>
                        <td className="max-w-[120px] truncate py-1.5 pr-2 text-[#45443E]">
                          {row.name}
                        </td>
                        <td className="whitespace-nowrap py-1.5 pr-2 font-medium text-[#171717]">
                          {row.prediksi}
                        </td>
                        <td className="py-1.5 pr-2 text-right text-[#68665F]">
                          {row.stok}
                        </td>
                        <td className="py-1.5 text-right">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[7px] font-semibold ${row.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${row.dotClass}`}
                            />
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Kartu Semi-Donut Melayang (tumpang tindih di sisi kanan, persis referensi!) */}
          <div className="absolute right-0 top-[24%] z-20 w-[182px] rounded-2xl border border-[#ECEBE7] bg-white p-3.5 text-[#171717] shadow-[0_20px_50px_rgba(0,0,0,0.34)] xl:w-[196px]">
            <div className="flex items-center justify-between gap-1">
              <div>
                <p className="text-[9.5px] font-semibold text-[#171717]">
                  Kondisi Stok
                </p>
                <p className="text-[7px] text-[#89877F]">
                  Distribusi status 186 SKU
                </p>
              </div>
              <span className="inline-flex items-center gap-0.5 rounded-md border border-[#ECEBE7] px-1.5 py-0.5 text-[7px] text-[#68665F]">
                Terkini
                <ChevronDown className="h-2 w-2" />
              </span>
            </div>

            {/* Semi-circle Segmented Gauge SVG (warna asli DashboardPage.jsx) */}
            <div className="relative mx-auto mt-2.5 flex flex-col items-center">
              <svg viewBox="0 0 180 100" className="h-[88px] w-[158px]" fill="none">
                {/* Segmen 1: Aman (#84CC16) */}
                <path
                  d="M 18 86 A 72 72 0 0 1 114 19"
                  stroke="#84CC16"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
                {/* Segmen 2: Waspada (#FACC15) */}
                <path
                  d="M 126 24 A 72 72 0 0 1 154 55"
                  stroke="#FACC15"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
                {/* Segmen 3: Kritis (#F97316) */}
                <path
                  d="M 159 67 A 72 72 0 0 1 162 86"
                  stroke="#F97316"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
              </svg>
              <div className="-mt-9 text-center">
                <p className="text-[7.5px] text-[#89877F]">Total SKU Aktif</p>
                <p className="text-[15px] font-bold tracking-tight text-[#171717]">
                  186 SKU
                </p>
              </div>
            </div>

            {/* Legenda bawah */}
            <div className="mt-3 space-y-1.5 border-t border-[#F0EFEC] pt-2.5">
              {STOCK_LEGEND.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between text-[8px]"
                >
                  <span className="flex items-center gap-1.5 text-[#55534D]">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.label}
                  </span>
                  <span className="font-semibold text-[#171717]">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default LoginPreviewPanel;
