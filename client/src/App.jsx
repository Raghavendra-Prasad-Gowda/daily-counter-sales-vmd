import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import PageLoader from './components/PageLoader';
import ErrorBoundary from './components/ErrorBoundary';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import VersionChecker from './VersionChecker';

import DailyInventory from './pages/DailyInventory';
import AggregatedInventory from './pages/AggregatedInventory';
import SalespersonBreakdown from './pages/SalespersonBreakdown';
import Products from './pages/Products';
import Categories from './pages/Categories';
import Rates from './pages/Rates';

import Reports from './pages/Reports';
import Users from './pages/Users';
import Settings from './pages/Settings';
import AuditLogs from './pages/AuditLogs';
import Customers from './pages/Customers';
import CustomerLedger from './pages/CustomerLedger';
import CustomerDailySummary from './pages/CustomerDailySummary';
import CustomerCreditAggregate from './pages/CustomerCreditAggregate';
import SalesDailySummary from './pages/SalesDailySummary';
import SalesCredit from './pages/SalesCredit';
import BulkEntry from './pages/BulkEntry';
import SalesCreditReport from './pages/SalesCreditReport';


const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" />;

  return children;
};

const AdminRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) return <PageLoader />;
  if (!user || user.role !== 'admin') return <Navigate to="/" />;

  return children;
};

const SalespersonRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) return <PageLoader />;
  if (!user || user.role !== 'salesperson') return <Navigate to="/" />;

  return children;
};

const SuperAdminRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) return <PageLoader />;
  if (!user || user.role !== 'admin' || !user.isSuperAdmin) return <Navigate to="/" />;

  return children;
};

function App() {
  return (
    <ErrorBoundary>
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
            <Route path="breakdown" element={
              <AdminRoute>
                <SalespersonBreakdown />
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
            <Route path="customers" element={
              <AdminRoute>
                <Customers />
              </AdminRoute>
            } />
            <Route path="customers/bulk" element={
              <AdminRoute>
                <BulkEntry />
              </AdminRoute>
            } />
            <Route path="customers/daily-summary" element={
              <AdminRoute>
                <CustomerDailySummary />
              </AdminRoute>
            } />
            <Route path="customers/daily-summary/salespersons" element={
              <AdminRoute>
                <CustomerCreditAggregate />
              </AdminRoute>
            } />
            <Route path="customers/:id" element={
              <AdminRoute>
                <CustomerLedger />
              </AdminRoute>
            } />
            <Route path="sales-credit/bulk" element={
              <SalespersonRoute>
                <BulkEntry salesperson />
              </SalespersonRoute>
            } />
            <Route path="sales-credit/daily-summary" element={
              <SalespersonRoute>
                <SalesDailySummary />
              </SalespersonRoute>
            } />
            <Route path="sales-credit/report" element={
              <SalespersonRoute>
                <SalesCreditReport />
              </SalespersonRoute>
            } />
            <Route path="sales-credit" element={
              <SalespersonRoute>
                <SalesCredit />
              </SalespersonRoute>
            } />
            <Route path="settings" element={<Settings />} />
            <Route path="audit-logs" element={
              <SuperAdminRoute>
                <AuditLogs />
              </SuperAdminRoute>
            } />
          </Route>

          {/* Unknown addresses go home (and from there to /login when signed out) */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
