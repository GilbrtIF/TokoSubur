
import api from './api';

const BASE_PATH = '/data-processing';

/**
 * Mengambil data dari envelope respons Express.
 */
const getPayload = (response) => response.data?.data ?? response.data;

/**
 * Membentuk endpoint berdasarkan processing run.
 */
const getRunPath = (runId) => {
  if (!runId || typeof runId !== 'string') {
    throw new Error('Processing run ID tidak valid.');
  }

  return `${BASE_PATH}/runs/${encodeURIComponent(runId)}`;
};

/**
 * 1. Mendapatkan daftar processing runs.
 *
 * params dapat berisi pagination dan filter yang didukung backend.
 */
export async function getProcessingRuns(params = {}) {
  const response = await api.get(`${BASE_PATH}/runs`, {
    params,
  });

  return getPayload(response);
}

/**
 * 2. Mendapatkan detail satu processing run.
 */
export async function getProcessingRun(runId) {
  const response = await api.get(getRunPath(runId));

  return getPayload(response);
}

/**
 * 3. Upload ZIP untuk diproses.
 *
 * Upload dapat berlangsung lama karena Express menunggu FastAPI
 * menyelesaikan processing dan menyimpan artefak ke Supabase.
 *
 * onUploadProgress hanya mengukur pengiriman file browser -> Express,
 * bukan keseluruhan proses pemrosesan.
 */
export async function uploadProcessingRun(file, onUploadProgress) {
  if (!(file instanceof File)) {
    throw new Error('File yang diunggah tidak valid.');
  }

  if (!file.name.toLowerCase().endsWith('.zip')) {
    throw new Error('Format file harus ZIP.');
  }

  const formData = new FormData();
  formData.append('file', file);

  const response = await api.post(
    `${BASE_PATH}/runs`,
    formData,
    {
      timeout: 360000,
      onUploadProgress: (event) => {
        if (typeof onUploadProgress !== 'function') return;

        const total = event.total || file.size;

        onUploadProgress({
          loaded: event.loaded,
          total,
          percentage: total
            ? Math.round((event.loaded / total) * 100)
            : 0,
        });
      },
    },
  );

  return {
    ...getPayload(response),
    message: response.data?.message,
  };
}

/**
 * 4. Preview tabel hasil processing.
 */
export async function getTablePreview(runId, tableName, params = {}) {
  if (!tableName || typeof tableName !== 'string') {
    throw new Error('Nama tabel tidak valid.');
  }

  const response = await api.get(
    `${getRunPath(runId)}/tables/${encodeURIComponent(tableName)}/preview`,
    {
      params,
      timeout: 120000,
    },
  );

  return getPayload(response);
}

/**
 * 5. Preview baris yang ditolak.
 */
export async function getRejectedRows(runId, params = {}) {
  const response = await api.get(
    `${getRunPath(runId)}/rejected-rows`,
    {
      params,
      timeout: 120000,
    },
  );

  return getPayload(response);
}

/**
 * 6. Preview change log.
 */
export async function getChangeLog(runId, params = {}) {
  const response = await api.get(
    `${getRunPath(runId)}/change-log`,
    {
      params,
      timeout: 120000,
    },
  );

  return getPayload(response);
}

/**
 * 7. Mendapatkan event history.
 */
export async function getProcessingEvents(runId) {
  const response = await api.get(
    `${getRunPath(runId)}/events`,
  );

  return getPayload(response);
}

/**
 * Helper download artefak.
 *
 * Mengembalikan Blob beserta metadata response agar komponen UI
 * dapat menentukan nama file unduhan.
 */
const downloadFile = async (url) => {
  const response = await api.get(url, {
    responseType: 'blob',
    timeout: 180000,
  });

  return {
    blob: response.data,
    contentType: response.headers['content-type'],
    contentDisposition: response.headers['content-disposition'],
  };
};

/**
 * 8. Download CSV dari tabel tertentu.
 */
export async function downloadProcessingTable(runId, tableName) {
  if (!tableName || typeof tableName !== 'string') {
    throw new Error('Nama tabel tidak valid.');
  }

  return downloadFile(
    `${getRunPath(runId)}/tables/${encodeURIComponent(tableName)}`,
  );
}

/**
 * 9. Download seluruh artefak dalam ZIP.
 */
export async function downloadProcessingArtifacts(runId) {
  return downloadFile(
    `${getRunPath(runId)}/artifacts`,
  );
}

/**
 * 10. Mengirim keputusan review.
 *
 * decision: 'approve' | 'reject'
 * note: wajib, maksimal 2000 karakter.
 */
export async function submitProcessingReview(runId, payload) {
  if (!payload || !['approve', 'reject'].includes(payload.decision)) {
    throw new Error('Keputusan review tidak valid.');
  }

  if (
    typeof payload.note !== 'string' ||
    !payload.note.trim()
  ) {
    throw new Error('Catatan review wajib diisi.');
  }

  const response = await api.post(
    `${getRunPath(runId)}/review`,
    {
      decision: payload.decision,
      note: payload.note.trim(),
    },
  );

  return {
    ...getPayload(response),
    message: response.data?.message,
  };
}
