import { useState } from 'react';
import { changePasswordService } from '../../services/authService';

const inputClass =
  'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-[#C6F25E]';

function ChangePasswordForm() {
  const [form, setForm] = useState({ oldPassword: '', newPassword: '', confirm: '' });
  const [status, setStatus] = useState({ type: '', message: '' });
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    setStatus({ type: '', message: '' });
  };

  // Aturan identik dengan Back-End (authController.changePassword).
  const validate = () => {
    if (!form.oldPassword) return 'Password lama wajib diisi.';
    if (form.newPassword.length < 8 || form.newPassword.length > 72) {
      return 'Password baru harus 8-72 karakter.';
    }
    if (!/[A-Za-z]/.test(form.newPassword) || !/\d/.test(form.newPassword)) {
      return 'Password baru harus mengandung minimal satu huruf dan satu angka.';
    }
    if (form.newPassword !== form.confirm) return 'Konfirmasi password tidak sama.';
    if (form.newPassword === form.oldPassword) return 'Password baru harus berbeda dari password lama.';
    return '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setStatus({ type: 'error', message: problem });
      return;
    }

    setSubmitting(true);
    try {
      const result = await changePasswordService({
        oldPassword: form.oldPassword,
        newPassword: form.newPassword,
      });
      setForm({ oldPassword: '', newPassword: '', confirm: '' });
      setStatus({ type: 'success', message: result?.message || 'Password berhasil diperbarui.' });
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-md space-y-4 rounded-2xl border border-gray-100 bg-white p-6 shadow-[0_2px_10px_rgb(0,0,0,0.02)]"
    >
      <h2 className="text-base font-bold text-gray-900">Ganti Password</h2>

      <label className="block text-xs font-semibold text-gray-500">
        Password Lama
        <input type="password" autoComplete="current-password" value={form.oldPassword} onChange={handleChange('oldPassword')} className={inputClass} />
      </label>
      <label className="block text-xs font-semibold text-gray-500">
        Password Baru
        <input type="password" autoComplete="new-password" value={form.newPassword} onChange={handleChange('newPassword')} className={inputClass} />
      </label>
      <label className="block text-xs font-semibold text-gray-500">
        Konfirmasi Password Baru
        <input type="password" autoComplete="new-password" value={form.confirm} onChange={handleChange('confirm')} className={inputClass} />
      </label>

      {status.message && (
        <p
          role={status.type === 'error' ? 'alert' : 'status'}
          className={`text-sm ${status.type === 'error' ? 'text-red-600' : 'text-green-700'}`}
        >
          {status.message}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:opacity-60"
      >
        {submitting ? 'Menyimpan...' : 'Simpan Password'}
      </button>
    </form>
  );
}

export default ChangePasswordForm;