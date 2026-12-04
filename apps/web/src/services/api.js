import axios from 'axios';

// Dikirim ke window saat Back-End menolak token (401) pada sesi yang sedang aktif.
// AuthProvider mendengarkan event ini dan membersihkan sesi tanpa reload halaman.
export const AUTH_EXPIRED_EVENT = 'auth:expired';

// VITE_API_URL sudah mencakup prefix /api (lihat .env.example).
const baseURL = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(
  /\/+$/,
  '',
);

const api = axios.create({
  baseURL,
  timeout: 15000,
});

// Request Interceptor
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('accessToken');

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error),
);

// Response Interceptor
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isLoginRequest = error.config?.url?.includes('/authentications');
    const hadSession = Boolean(localStorage.getItem('accessToken'));

    // 401 pada login = kredensial salah, biarkan halaman login menampilkan pesannya.
    // 401 pada sesi aktif = token kedaluwarsa/tidak valid.
    if (error.response?.status === 401 && hadSession && !isLoginRequest) {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('userData');
      window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    }

    return Promise.reject(error);
  },
);

export default api;
