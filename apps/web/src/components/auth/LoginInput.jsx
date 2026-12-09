import { useState } from 'react';
import { User, Eye, EyeOff } from 'lucide-react';
import PropTypes from 'prop-types';
import useInput from '../../hooks/useInput'; // ✅ Path ini benar karena naik 2 folder ke 'src'

function LoginInput({ onLogin, submitting }) {
  const [showPassword, setShowPassword] = useState(false);

  const [username, onUsernameChange] = useInput('');
  const [password, onPasswordChange] = useInput('');

  const handleSubmit = (event) => {
    event.preventDefault();
    onLogin({ username, password });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      
      {/* Input Username */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
          Username
        </label>
        <div className="relative">
          <input 
            type="text"
            placeholder="Masukkan username"
            value={username}
            onChange={onUsernameChange}
            required
            className="w-full bg-[#F3F4F6] text-gray-700 text-base sm:text-sm rounded-xl px-4 py-3.5 outline-none focus:ring-2 focus:ring-[#C6F25E] transition-all placeholder:text-gray-400"
          />
          <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none">
            <User className="w-5 h-5 text-gray-400" />
          </div>
        </div>
      </div>

      {/* Input Password */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
          Password
        </label>
        <div className="relative">
          <input
            type={showPassword ? 'text' : 'password'}
            placeholder="••••••••••••"
            value={password}
            onChange={onPasswordChange}
            required
            className="w-full bg-[#F3F4F6] text-gray-700 text-base sm:text-sm rounded-xl px-4 py-3.5 outline-none focus:ring-2 focus:ring-[#C6F25E] transition-all placeholder:text-gray-400 tracking-widest"
          />
          
          {/* Tombol Ikon Mata */}
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-gray-400 hover:text-gray-600 transition-colors focus:outline-none"
            aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
          >
            {showPassword ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Tombol Sign In */}
      <button 
        type="submit" 
        disabled={submitting}
        className="w-full flex items-center justify-center gap-2 bg-[#C6F25E] hover:bg-[#b5e04c] text-black font-semibold text-sm rounded-full px-6 py-3.5 transition-colors disabled:opacity-70 disabled:cursor-not-allowed"
      >
        {submitting ? 'Loading...' : 'Sign In'}
        {!submitting && (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3" />
          </svg>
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
