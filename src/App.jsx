import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { AgriStoreProvider } from './context/AgriStoreContext.jsx';
import Layout from './components/Layout.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import LoginPage from './pages/LoginPage.jsx';
import FarmerPage from './pages/FarmerPage.jsx';
import ManagerPage from './pages/ManagerPage.jsx';
import TracePage from './pages/TracePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

export default function App() {
  return (
    <AuthProvider>
      <AgriStoreProvider>
        <BrowserRouter>
          <Routes>
            {/* Split-Screen Landing & Real Authentication */}
            <Route path="/" element={<LoginPage />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Farmer & Manager Workspaces (render Layout with role-specific docked sidebar directly) */}
            <Route
              path="/farmer"
              element={
                <ProtectedRoute allowedRoles={['farmer']}>
                  <FarmerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/manager"
              element={
                <ProtectedRoute allowedRoles={['manager']}>
                  <ManagerPage />
                </ProtectedRoute>
              }
            />
            <Route path="/admin" element={<Navigate to="/manager" replace />} />

            {/* Public Verification Shell */}
            <Route element={<Layout />}>
              {/* Public Buyer Quality Certificate (No Login Required) */}
              <Route path="/trace/:batchId" element={<TracePage />} />
              <Route path="/trace" element={<TracePage />} />
            </Route>

            {/* 404 Fallback */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </AgriStoreProvider>
    </AuthProvider>
  );
}
