import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { loginService } from '../services/authService';
import LoginInput from '../components/auth/LoginInput';

function LoginPage() {
  const { login, sessionExpired } = useAuth();
  const navigate = useNavigate();

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  async function handleLogin({ username, password }) {
    setSubmitting(true);
    setErrorMessage('');

    try {
      const response = await loginService({ username, password });
      login(response.accessToken, response.user);
      navigate('/dashboard', { replace: true });
    } catch (error) {
      setErrorMessage(error.message || 'Login gagal. Silakan coba kembali.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#FAF9F6] p-3 font-sans sm:p-4">
      <div className="w-full max-w-md rounded-[24px] bg-white p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:rounded-[32px] sm:p-8 md:p-10">
        
        {/* Logo dan Judul */}
        <div className="flex items-center gap-2 mb-8">
          <div className="w-8 h-8 bg-[#C6F25E] rounded-lg flex items-center justify-center">
            <svg className="w-5 h-5 text-black" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <span className="text-xl font-bold text-gray-900 tracking-tight">SuburOnline</span>
        </div>

        {/* Teks Sambutan */}
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Welcome Back</h2>
          <p className="text-sm text-gray-500">
            Sign in to access the SuburOnline Inventory System.
          </p>
        </div>

        <LoginInput onLogin={handleLogin} submitting={submitting} />

        {/* Pesan error dari API atau koneksi jaringan */}
        {sessionExpired && !errorMessage && (
          <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-xl">
            <p className="text-amber-700 text-sm text-center" role="status">
              Sesi Anda telah berakhir. Silakan login kembali.
            </p>
          </div>
        )}

        {errorMessage && (
          <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-xl">
            <p className="text-red-600 text-sm text-center" role="alert">
              {errorMessage}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default LoginPage;
