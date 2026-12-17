import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import UserOverviewPage from './pages/user/UserOverviewPage';
import DatasetsPage from './pages/user/DatasetsPage';
import AnalyticsWorkspacePage from './pages/user/AnalyticsWorkspacePage';
import VisualizationStudioPage from './pages/user/VisualizationStudioPage';
import AiInsightsPage from './pages/user/AiInsightsPage';
import ReportsHistoryPage from './pages/user/ReportsHistoryPage';
import AdminOverviewPage from './pages/admin/AdminOverviewPage';
import AdminUsersPage from './pages/admin/AdminUsersPage';
import AdminDatasetsPage from './pages/admin/AdminDatasetsPage';
import AdminAiUsagePage from './pages/admin/AdminAiUsagePage';
import AdminSystemPage from './pages/admin/AdminSystemPage';
import AdminSettingsPage from './pages/admin/AdminSettingsPage';

function ProtectedRoute({ children, adminOnly = false }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && user.role !== 'ADMIN') return <Navigate to="/app/overview" replace />;
  return <Layout>{children}</Layout>;
}

function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) {
    return <Navigate to={user.role === 'ADMIN' ? '/admin/overview' : '/app/overview'} replace />;
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />

          {/* User Dashboard Modules A-F */}
          <Route path="/app/overview" element={<ProtectedRoute><UserOverviewPage /></ProtectedRoute>} />
          <Route path="/app/datasets" element={<ProtectedRoute><DatasetsPage /></ProtectedRoute>} />
          <Route path="/app/workspace" element={<ProtectedRoute><AnalyticsWorkspacePage /></ProtectedRoute>} />
          <Route path="/app/studio" element={<ProtectedRoute><VisualizationStudioPage /></ProtectedRoute>} />
          <Route path="/app/insights" element={<ProtectedRoute><AiInsightsPage /></ProtectedRoute>} />
          <Route path="/app/reports" element={<ProtectedRoute><ReportsHistoryPage /></ProtectedRoute>} />

          {/* Admin Dashboard Modules A-F */}
          <Route path="/admin/overview" element={<ProtectedRoute adminOnly><AdminOverviewPage /></ProtectedRoute>} />
          <Route path="/admin/users" element={<ProtectedRoute adminOnly><AdminUsersPage /></ProtectedRoute>} />
          <Route path="/admin/datasets" element={<ProtectedRoute adminOnly><AdminDatasetsPage /></ProtectedRoute>} />
          <Route path="/admin/ai-usage" element={<ProtectedRoute adminOnly><AdminAiUsagePage /></ProtectedRoute>} />
          <Route path="/admin/system" element={<ProtectedRoute adminOnly><AdminSystemPage /></ProtectedRoute>} />
          <Route path="/admin/settings" element={<ProtectedRoute adminOnly><AdminSettingsPage /></ProtectedRoute>} />

          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
