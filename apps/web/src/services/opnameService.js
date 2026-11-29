const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function saveOpname({ date, sku, bulk }) {
  await wait(600);
  const count = (list) => list.length;
  return {
    status: 'success',
    message: `Simulasi: opname ${date} tersimpan (${count(sku)} SKU, ${count(bulk)} bahan induk).`,
  };
}