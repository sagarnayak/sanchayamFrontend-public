import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, useNavigate, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import GuestRoute from './components/GuestRoute'
import AppShell from './components/AppShell'
import ErrorBoundary from './components/ErrorBoundary'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/auth/LoginPage'
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage'
import VerifyOtpPage from './pages/auth/VerifyOtpPage'
import ResetPasswordPage from './pages/auth/ResetPasswordPage'
import InviteSignupPage from './pages/auth/InviteSignupPage'
import SetupPage from './pages/auth/SetupPage'
import Dashboard from './pages/Dashboard'
import Profile from './pages/Profile'
import Admin from './pages/Admin'
import AdminCollectors from './pages/AdminCollectors'
import AdminFx from './pages/AdminFx'
import AdminNotifications from './pages/AdminNotifications'
import AdminAssets from './pages/AdminAssets'
import AdminPrices from './pages/AdminPrices'
import AdminPricesHistory from './pages/AdminPricesHistory'
import Holdings from './pages/Holdings'
import Portfolio from './pages/Portfolio'
import HoldingDetail from './pages/HoldingDetail'
import AssetDetail from './pages/AssetDetail'
import Connections from './pages/Connections'
import Ledger from './pages/Ledger'
import { cachedGet } from './lib/apiCache'
import './index.css'

function AppRoutes() {
  const navigate = useNavigate()

  useEffect(() => {
    cachedGet('/auth/setup-status', 60 * 60 * 1000).then(res => {
      if (res.data.setup_complete === false) navigate('/setup', { replace: true })
    }).catch(() => {})
  }, [navigate])

  return (
    <Routes>
      {/* guest only - redirect to dashboard if logged in */}
      <Route element={<GuestRoute />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/verify-otp" element={<VerifyOtpPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/invite/:token" element={<InviteSignupPage />} />
      </Route>

      {/* setup is always accessible - handles its own logic */}
      <Route path="/setup" element={<SetupPage />} />

      {/* protected - inside AppShell */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<ErrorBoundary label="Dashboard"><Dashboard /></ErrorBoundary>} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/admin/collectors" element={<AdminCollectors />} />
          <Route path="/admin/fx" element={<AdminFx />} />
          <Route path="/admin/notifications" element={<AdminNotifications />} />
          <Route path="/admin/assets" element={<AdminAssets />} />
          <Route path="/admin/prices" element={<AdminPrices />} />
          <Route path="/admin/prices/history/:dataType" element={<AdminPricesHistory />} />
          <Route path="/portfolio" element={<ErrorBoundary label="Portfolio"><Portfolio /></ErrorBoundary>} />
          <Route path="/holdings" element={<ErrorBoundary label="Holdings"><Holdings /></ErrorBoundary>} />
          <Route path="/holdings/:id" element={<HoldingDetail />} />
          <Route path="/assets/:assetId" element={<AssetDetail />} />
          <Route path="/ledger" element={<ErrorBoundary label="Ledger"><Ledger /></ErrorBoundary>} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}
