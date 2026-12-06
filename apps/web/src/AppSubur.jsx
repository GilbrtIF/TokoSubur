import { Route, Routes, Navigate } from 'react-router-dom';
import MainLayout from './components/layout/MainLayout';
import { useAuth } from './hooks/useAuth';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import InventoryPage from './pages/InventoryPage';
import StockHistoryPage from './pages/StockHistoryPage';
import TransactionsPage from './pages/TransactionsPage';
/*import SalesAnalyticsPage from './pages/SalesAnalyticsPage';*/
/*import AIAgentsPage from './pages/AIAgentsPage';*/
import SettingsPage from './pages/SettingsPage';
import DataProcessingPage from './pages/DataProcessingPage';
import ComingSoonPage from './pages/ComingSoonPage';

function AppSubur() {
  const { isAuthenticated } = useAuth();

  return (
    <Routes>
      {/* Route Login (Tanpa Sidebar) */}
      <Route
        path="/login"
        element={
          isAuthenticated ? <Navigate to="/dashboard" replace /> : <LoginPage />
        }
      />

      {/* Route Utama (Dengan Sidebar / MainLayout) */}
      {isAuthenticated && (
        <Route element={<MainLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/inventory" element={<InventoryPage />} />
          <Route path="/inventory/history" element={<StockHistoryPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/data-processing" element={<DataProcessingPage />} />
          <Route
            path="/analytics"
            element={
              <ComingSoonPage
                title="Sales Analytics"
                description="Halaman analitik penjualan sedang dikembangkan."
              />
            }
          />
          <Route
            path="/ai-agents"
            element={
              <ComingSoonPage
                title="AI Agents"
                description="Halaman AI Agents sedang dikembangkan untuk mendukung analisis dan otomatisasi operasional toko."
              />
            }
          />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      )}

      {/* Default & Fallback Route */}
      <Route
        path="*"
        element={<Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />}
      />
    </Routes>
  );
}

export default AppSubur;