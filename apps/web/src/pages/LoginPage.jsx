import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Sparkles, TrendingUp } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { loginService } from '../services/authService';
import LoginInput from '../components/auth/LoginInput';
import LoginPreviewPanel from '../components/auth/LoginPreviewPanel';
import logo from '../assets/suburonline-logo.png';

const PLATFORM_FEATURES = [
  { label: 'Forecast N-HiTS', icon: TrendingUp },
  { label: 'Inventory & Restok', icon: Box },
  { label: 'AI Agents RAG', icon: Sparkles },
];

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
    <div className="grid min-h-dvh w-full bg-white font-sans text-[#171717] lg:grid-cols-2">
      {/* Section Kiri: Brand, Form Login, dan Footer */}
      <div className="flex min-h-dvh flex-col justify-between px-6 py-6 sm:px-10 lg:px-12 xl:px-16">
        {/* Top-left Logo */}
        <header className="flex items-center gap-2.5">
          <img
            src={logo}
            alt="SuburOnline"
            className="h-9 w-9 shrink-0 object-contain"
          />
          <span className="text-lg font-bold tracking-tight text-[#171717]">
            SuburOnline
          </span>
        </header>

        {/* Form Login di Tengah */}
        <main className="mx-auto w-full max-w-[400px] py-10">
          <div className="mb-8 text-center">
            <h1 className="text-[32px] font-bold tracking-tight text-[#171717]">
              Welcome Back
            </h1>
            <p className="mt-2 text-sm text-[#89877F]">
              Masukkan username dan password untuk mengakses akun Anda.
            </p>
          </div>

          <LoginInput onLogin={handleLogin} submitting={submitting} />

          {/* Pesan sesi berakhir */}
          {sessionExpired && !errorMessage && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <p className="text-center text-sm text-amber-700" role="status">
                Sesi Anda telah berakhir. Silakan login kembali.
              </p>
            </div>
          )}

          {/* Pesan error dari API atau koneksi jaringan */}
          {errorMessage && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3">
              <p className="text-center text-sm text-red-600" role="alert">
                {errorMessage}
              </p>
            </div>
          )}

          {/* Divider & Ringkasan Fitur Internal (menggantikan OAuth pada referensi) */}
          <div className="my-7 flex items-center gap-3">
            <span className="h-px flex-1 bg-[#ECEBE7]" />
            <span className="text-[11px] font-medium text-[#A09E96]">
              Terintegrasi Dengan
            </span>
            <span className="h-px flex-1 bg-[#ECEBE7]" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {PLATFORM_FEATURES.map(({ label, icon: Icon }) => (
              <div
                key={label}
                className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-[#ECEBE7] bg-[#FAF9F6] px-2 py-2.5 text-center"
              >
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#141411] text-[#D7F45E]">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="text-[10px] font-semibold leading-tight text-[#45443E]">
                  {label}
                </span>
              </div>
            ))}
          </div>

          <p className="mt-6 text-center text-xs text-[#89877F]">
            Belum memiliki akun?{' '}
            <span className="font-semibold text-[#171717]">
              Hubungi Owner Toko Subur.
            </span>
          </p>
        </main>

        {/* Bottom Footer persis posisi referensi */}
        <footer className="flex flex-col items-center justify-between gap-2 text-[11px] text-[#A09E96] sm:flex-row">
          <span>Copyright &copy; 2026 SuburOnline · Toko Pertanian Subur.</span>
          <span>Inventory &amp; Forecasting System</span>
        </footer>
      </div>

      {/* Section Kanan: Panel Hero & Visualisasi Fitur SuburOnline */}
      <div className="hidden p-4 lg:flex xl:p-5">
        <LoginPreviewPanel />
      </div>
    </div>
  );
}

export default LoginPage;
