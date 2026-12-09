import api from './api';
import { extractError } from '../utils/apiError';

const sendFile = async (path, file) => {
  const form = new FormData();
  form.append('file', file);
  try {
    const response = await api.post(path, form, { timeout: 60000 });
    if (response.data?.status !== 'success' || !response.data?.data) throw new Error('Format respons import metrik tidak sesuai.');
    return response.data.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memproses metrik marketplace.'), { cause: error });
  }
};

export const previewMarketplaceMetrics = (file) => sendFile('/marketplace-metrics/import/preview', file);
export const commitMarketplaceMetrics = (file) => sendFile('/marketplace-metrics/import/commit', file);
