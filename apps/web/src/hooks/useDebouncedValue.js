import { useEffect, useState } from 'react';

/** Menunda perubahan nilai agar request API tidak dikirim di setiap ketukan tombol. */
export function useDebouncedValue(value, delay = 400) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timeoutId = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timeoutId);
  }, [value, delay]);

  return debounced;
}
