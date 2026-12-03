import { useEffect, useState } from 'react';
import { getDashboardData } from '../services/dashboardService';

// Memuat data Dashboard setiap periode berubah.
// "loading" = periode yang diminta belum sama dengan periode yang sudah selesai dimuat.
export function useDashboard(period) {
  const [result, setResult] = useState({ period: null, data: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    getDashboardData(period)
      .then((data) => { if (!cancelled) setResult({ period, data, error: '' }); })
      .catch((e) => { if (!cancelled) setResult({ period, data: null, error: e.message || 'Gagal memuat data.' }); });
    return () => { cancelled = true; };
  }, [period]);

  return { data: result.data, error: result.error, loading: result.period !== period };
}
