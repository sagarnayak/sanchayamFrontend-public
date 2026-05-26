import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function GuestRoute() {
  const { user, loading } = useAuth()
  if (loading) return <div style={{ minHeight: '100vh', background: '#0D1117' }} />
  if (user) return <Navigate to="/dashboard" replace />
  return <Outlet />
}
