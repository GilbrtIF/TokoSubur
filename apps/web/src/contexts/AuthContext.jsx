import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useQueryClient } from '@tanstack/react-query';
import { AuthContext } from './auth-context';
import { AUTH_EXPIRED_EVENT } from '../services/api';
import { getMeService } from '../services/authService';

const readStoredUser = () => {
  const savedUser = localStorage.getItem('userData');

  if (!savedUser) return null;

  try {
    return JSON.parse(savedUser);
  } catch {
    // Bersihkan data sesi yang rusak agar aplikasi tidak gagal saat dirender.
    localStorage.removeItem('userData');
    localStorage.removeItem('accessToken');
    return null;
  }
};

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState(
    () => localStorage.getItem('accessToken') || null,
  );
  const [user, setUser] = useState(readStoredUser);
  const [sessionExpired, setSessionExpired] = useState(false);

  const login = useCallback((accessToken, userData) => {
    if (!accessToken || !userData) {
      throw new Error('Token dan data pengguna diperlukan untuk membuat sesi.');
    }

    setToken(accessToken);
    setUser(userData);
    setSessionExpired(false);
    localStorage.setItem('accessToken', accessToken);
    localStorage.setItem('userData', JSON.stringify(userData));
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('accessToken');
    localStorage.removeItem('userData');
    queryClient.clear();
  }, [queryClient]);

  // Back-End menolak token (401) -> api.js sudah menghapus storage, sinkronkan state.
  useEffect(() => {
    const handleExpired = () => {
      setToken(null);
      setUser(null);
      setSessionExpired(true);
    };

    window.addEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleExpired);
  }, []);

  // Validasi sesi tersimpan saat aplikasi dibuka. Bila token sudah tidak valid,
  // interceptor akan memicu AUTH_EXPIRED_EVENT. Error jaringan sengaja diabaikan
  // agar pengguna tidak dikeluarkan hanya karena Back-End sedang mati.
  useEffect(() => {
    if (!localStorage.getItem('accessToken')) return undefined;

    let cancelled = false;

    getMeService()
      .then((freshUser) => {
        if (cancelled || !localStorage.getItem('accessToken')) return;
        setUser(freshUser);
        localStorage.setItem('userData', JSON.stringify(freshUser));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const authValue = useMemo(
    () => ({
      token,
      user,
      isAuthenticated: Boolean(token),
      sessionExpired,
      login,
      logout,
    }),
    [token, user, sessionExpired, login, logout],
  );

  return (
    <AuthContext.Provider value={authValue}>
      {children}
    </AuthContext.Provider>
  );
}

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
};
