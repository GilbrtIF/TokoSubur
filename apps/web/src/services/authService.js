import api from './api';

/**
 * Mengautentikasi pengguna melalui Back-End.
 * Kontrak: POST /api/authentications
 * Body: { username, password }
 * Response: { status: 'success', data: { accessToken, user } }
 */
export const loginService = async ({ username, password }) => {
  const normalizedUsername = username?.trim();

  if (!normalizedUsername || !password) {
    throw new Error('Username dan password wajib diisi.');
  }

  try {
    const response = await api.post('/authentications', {
      username: normalizedUsername,
      password,
    });

    const payload = response.data;
    const authData = payload?.data;

    if (
      payload?.status !== 'success' ||
      typeof authData?.accessToken !== 'string' ||
      !authData.accessToken ||
      !authData.user
    ) {
      throw new Error(
        payload?.message || 'Format response autentikasi dari server tidak sesuai.',
      );
    }

    return {
      accessToken: authData.accessToken,
      user: authData.user,
    };
  } catch (error) {
    const apiMessage = error.response?.data?.message;

    if (apiMessage) {
      throw new Error(apiMessage, { cause: error });
    }

    if (error.code === 'ERR_NETWORK') {
      throw new Error(
        'Tidak dapat terhubung ke server. Pastikan Back-End berjalan di http://localhost:3000.',
        { cause: error },
      );
    }

    if (error.code === 'ECONNABORTED') {
      throw new Error(
        'Server terlalu lama merespons. Silakan coba kembali.',
        { cause: error },
      );
    }

    // Pertahankan error validasi response yang memang sudah berupa Error.
    if (error instanceof Error) {
      throw error;
    }

    throw new Error('Login gagal. Silakan coba kembali.', { cause: error });
  }
};

/**
 * Profil pengguna dari token. Kontrak: GET /api/auth/me
 * Dipakai untuk memastikan sesi tersimpan masih valid saat aplikasi dibuka.
 */
export const getMeService = async () => {
  const response = await api.get('/auth/me');
  const user = response.data?.data;

  if (response.data?.status !== 'success' || !user) {
    throw new Error('Format response profil dari server tidak sesuai.');
  }

  return user;
};

/**
 * Ganti password. Kontrak: PUT /api/auth/password
 * Body: { oldPassword, newPassword }
 */
export const changePasswordService = async ({ oldPassword, newPassword }) => {
  try {
    const response = await api.put('/auth/password', { oldPassword, newPassword });
    return response.data;
  } catch (error) {
    const apiMessage = error.response?.data?.message;
    if (apiMessage) throw new Error(apiMessage, { cause: error });
    if (error.code === 'ERR_NETWORK') {
      throw new Error('Tidak dapat terhubung ke server.', { cause: error });
    }
    throw new Error('Gagal mengganti password.', { cause: error });
  }
};
