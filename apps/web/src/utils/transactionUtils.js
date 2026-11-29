export const formatRupiah = (value) => `Rp${Number(value || 0).toLocaleString('id-ID')}`;

export const toDisplayDate = (iso) => (iso ? iso.split('-').reverse().join('-') : '-');

export const todayString = () => new Date().toISOString().slice(0, 10);

export const CHANNELS = ['Shopee', 'TikTok Shop', 'Tokopedia', 'Offline'];

export const CHANNEL_STYLES = {
  Shopee: 'bg-orange-100 text-orange-600',
  Tokopedia: 'bg-green-100 text-green-700',
  Offline: 'bg-blue-100 text-blue-600',
  'TikTok Shop': 'bg-black text-white',
};

// tebak kanal dari nama file, missalnya "laporan_shopee.csv" - "Shopee"
export const guessChannel = (fileName) => {
  const name = fileName.toLowerCase().replace(/[\s_-]/g, '');
  return CHANNELS.find((c) => name.includes(c.toLowerCase().replace(/\s/g, ''))) || '';
};