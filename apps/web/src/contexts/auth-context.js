import { createContext } from 'react';

// Dipisahkan dari AuthProvider agar kompatibel dengan React Fast Refresh.
export const AuthContext = createContext(null);
