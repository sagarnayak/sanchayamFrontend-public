import { createContext, useContext, useEffect, useRef, useState } from 'react'
import api from '../lib/api'
import { tokenStore } from '../lib/tokenStore'

export interface AuthUser {
  id: string
  profile_code: string
  email: string
  name: string
  base_currency: string
  is_master_admin: boolean
}

interface AuthContextValue {
  user: AuthUser | null
  loading: boolean
  login: (accessToken: string) => Promise<void>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const refreshAttempted = useRef(false)

  useEffect(() => {
    if (refreshAttempted.current) return
    refreshAttempted.current = true

    api.post('/auth/refresh')
      .then(async res => {
        tokenStore.set(res.data.access_token)
        const me = await api.get('/auth/me')
        setUser(me.data)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const login = async (accessToken: string) => {
    tokenStore.set(accessToken)
    const res = await api.get('/auth/me')
    setUser(res.data)
  }

  const logout = async () => {
    try {
      await api.post('/auth/logout')
    } finally {
      tokenStore.clear()
      setUser(null)
      try {
        Object.keys(localStorage).filter(k => k.startsWith('sch_')).forEach(k => localStorage.removeItem(k))
      } catch {}
    }
  }

  const refreshUser = async () => {
    const res = await api.get('/auth/me')
    setUser(res.data)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
