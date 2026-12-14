const round2 = (value) => Math.round(Number(value) * 100) / 100;

const MAX_SUMBER_LENGTH = 200;

const clipText = (value, maxLength) =>
  value && value.length > maxLength
    ? `${value.slice(0, maxLength - 3)}...`
    : value;

const isValidIsoDate = (dateStr) => {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }

  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

module.exports = {
  round2,
  MAX_SUMBER_LENGTH,
  clipText,
  isValidIsoDate,
};