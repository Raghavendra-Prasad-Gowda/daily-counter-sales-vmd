import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import VersionChecker from './VersionChecker';

import DailyInventory from './pages/DailyInventory';
import AggregatedInventory from './pages/AggregatedInventory';
import Products from './pages/Products';
import Categories from './pages/Categories';
import Rates from './pages/Rates';

import Reports from './pages/Reports';
import Users from './pages/Users';
import Settings from './pages/Settings';

const PageLoader = () => (
  <div className="min-h-screen bg-gradient-to-br from-[#4A90E2] via-[#2C5282] to-[#1a3a5c] flex flex-col items-center justify-center gap-8">
    <div className="relative flex items-center justify-center">
      <div className="absolute w-36 h-36 rounded-full bg-white/10 animate-ping [animation-delay:0ms]" />
      <div className="absolute w-24 h-24 rounded-full bg-white/15 animate-ping [animation-delay:300ms]" />
      <div className="absolute w-14 h-14 rounded-full bg-white/20 animate-ping [animation-delay:600ms]" />
      <span className="relative z-10 text-7xl drop-shadow-lg">🥛</span>
    </div>
    <div className="text-center">
      <p className="text-white font-bold text-xl tracking-wide">Vikas Milk Dairy</p>
      <p className="text-white/60 text-sm mt-1 tracking-widest uppercase">Loading…</p>
    </div>
  </div>
);

const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" />;

  return children;
};

const AdminRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) return <PageLoader />;
  if (!user || user.roles !== 'admin') return <Navigate to="/" />;

  return children;
};

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <VersionChecker />
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route path="/" element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }>
            <Route index element={<Dashboard />} />
            <Route path="inventory" element={<DailyInventory />} />
            <Route path="aggregated" element={
              <AdminRoute>
                <AggregatedInventory />
              </AdminRoute>
            } />
            <Route path="products" element={
              <AdminRoute>
                <Products />
              </AdminRoute>
            } />
            <Route path="categories" element={
              <AdminRoute>
                <Categories />
              </AdminRoute>
            } />
            <Route path="rates" element={
              <AdminRoute>
                <Rates />
              </AdminRoute>
            } />
            <Route path="users" element={
              <AdminRoute>
                <Users />
              </AdminRoute>
            } />
            <Route path="reports" element={
              <AdminRoute>
                <Reports />
              </AdminRoute>
            } />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
