import { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import PropTypes from 'prop-types';

const REMEMBERED_USERNAME_KEY = 'suburonline_remembered_username';

function getInitialRememberedUsername() {
  try {
    return localStorage.getItem(REMEMBERED_USERNAME_KEY) || '';
  } catch {
    return '';
  }
}

function LoginInput({ onLogin, submitting }) {
  const initialUsername = getInitialRememberedUsername();
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(Boolean(initialUsername));
  const [showForgotHint, setShowForgotHint] = useState(false);

  const handleSubmit = (event) => {
    event.preventDefault();
    try {
      if (rememberMe && username.trim()) {
        localStorage.setItem(REMEMBERED_USERNAME_KEY, username.trim());
      } else {
        localStorage.removeItem(REMEMBERED_USERNAME_KEY);
      }
    } catch {
      // Abaikan jika localStorage tidak tersedia
    }
    onLogin({ username, password });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Input Username */}
      <div className="space-y-1.5">
        <label
          htmlFor="login-username"
          className="block text-[13px] font-medium text-[#171717]"
        >
          Username
        </label>
        <input
          id="login-username"
          name="username"
          type="text"
          autoComplete="username"
          placeholder="Masukkan username Anda"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          className="w-full rounded-xl border border-[#E5E4DF] bg-white px-4 py-3 text-base text-[#171717] outline-none transition placeholder:text-[#A09E96] focus:border-[#171717] focus:ring-2 focus:ring-[#C6F25E] sm:text-sm"
        />
      </div>

      {/* Input Password */}
      <div className="space-y-1.5">
        <label
          htmlFor="login-password"
          className="block text-[13px] font-medium text-[#171717]"
        >
          Password
        </label>
        <div className="relative">
          <input
            id="login-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Masukkan password Anda"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="w-full rounded-xl border border-[#E5E4DF] bg-white py-3 pl-4 pr-11 text-base text-[#171717] outline-none transition placeholder:text-[#A09E96] focus:border-[#171717] focus:ring-2 focus:ring-[#C6F25E] sm:text-sm"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#89877F] transition hover:text-[#171717] focus:outline-none"
            aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
          >
            {showPassword ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Remember Me & Lupa Password */}
      <div className="flex items-center justify-between pt-0.5 text-xs">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[#68665F] select-none">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-4 w-4 rounded border-[#D6D4CD] accent-[#141411] focus:ring-2 focus:ring-[#C6F25E]"
          />
          <span>Remember Me</span>
        </label>

        <button
          type="button"
          onClick={() => setShowForgotHint((prev) => !prev)}
          className="font-medium text-[#171717] underline decoration-[#C6F25E] decoration-2 underline-offset-4 transition hover:text-[#4D7C0F]"
        >
          Forgot Your Password?
        </button>
      </div>

      {showForgotHint && (
        <div
          role="note"
          className="rounded-xl border border-[#ECEBE7] bg-[#FAF9F6] px-3.5 py-2.5 text-xs text-[#68665F]"
        >
          Hubungi Owner atau Administrator Toko Subur untuk melakukan reset password akun Anda.
        </div>
      )}

      {/* Tombol Log In */}
      <button
        type="submit"
        disabled={submitting}
        className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#C6F25E] px-6 py-3.5 text-sm font-semibold text-[#141411] shadow-[0_6px_20px_rgba(198,242,94,0.35)] transition hover:bg-[#b8e64b] active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#141411] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Memproses...</span>
          </>
        ) : (
          <span>Log In</span>
        )}
      </button>
    </form>
  );
}

LoginInput.propTypes = {
  onLogin: PropTypes.func.isRequired,
  submitting: PropTypes.bool,
};

export default LoginInput;
