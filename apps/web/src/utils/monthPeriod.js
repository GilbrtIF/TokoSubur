export const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export const currentMonth = () => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}`;
};

export const monthIndex = (month) => {
  const [year, number] = month.split('-').map(Number);
  return year * 12 + number - 1;
};

export const shiftMonth = (month, offset) => {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
};

export const countMonths = (from, to) => from && to ? monthIndex(to) - monthIndex(from) + 1 : 0;

export const monthBounds = (from, to = from) => {
  const [year, number] = to.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: `${from}-01`, to: `${to}-${String(lastDay).padStart(2, '0')}` };
};

export const formatMonth = (month) => {
  if (!month) return '';
  const [year, number] = month.split('-').map(Number);
  return `${MONTH_NAMES[number - 1]} ${year}`;
};

export const formatMonthRange = ({ from, to }) => from && to ? `${formatMonth(from)} – ${formatMonth(to)}` : 'Pilih rentang bulan';
