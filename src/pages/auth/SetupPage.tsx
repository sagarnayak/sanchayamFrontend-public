import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AuthLayout from '../../components/AuthLayout'
import api from '../../lib/api'
import { cachedGet, invalidateCache } from '../../lib/apiCache'
import { useAuth } from '../../context/AuthContext'


export default function SetupPage() {
  const navigate = useNavigate()
  const { login } = useAuth()
  const [checking, setChecking] = useState(true)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    cachedGet('/auth/setup-status', 60 * 60 * 1000).then(res => {
      if (res.data.setup_complete === true) {
        navigate('/login', { replace: true })
      } else {
        setChecking(false)
      }
    }).catch(() => setChecking(false))
  }, [navigate])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    setLoading(true)
    try {
      const res = await api.post('/auth/setup', { name, email, password })
      invalidateCache('/auth/setup-status')
      await login(res.data.access_token)
      navigate('/dashboard', { replace: true })
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(msg ?? 'Setup failed. Please try again.')
      setLoading(false)
    }
  }

  if (checking) {
    return (
      <AuthLayout title="Setting up..." subtitle="">
        <p style={{ color: '#8A8F9E', fontSize: '14px', textAlign: 'center' }}>Checking status...</p>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="First launch"
      subtitle="Create the master admin account. This can only be done once."
    >
      <form onSubmit={handleSubmit}>
        {error && <div className="auth-error">{error}</div>}

        <div className="auth-field">
          <label className="auth-label">Your name</label>
          <input
            className="auth-input"
            type="text"
            placeholder="Sagar"
            value={name}
            onChange={e => setName(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div className="auth-field">
          <label className="auth-label">Email</label>
          <input
            className="auth-input"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="auth-field">
          <label className="auth-label">Password</label>
          <div style={{ position: 'relative' }}>
            <input
              className="auth-input"
              type={showPassword ? 'text' : 'password'}
              placeholder="At least 8 characters"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              style={{ paddingRight: '44px' }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(v => !v)}
              style={{
                position: 'absolute',
                right: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: '#8A8F9E',
                fontSize: '13px',
                padding: '4px',
                fontFamily: 'inherit',
              }}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <button className="auth-btn" type="submit" disabled={loading}>
          {loading ? 'Creating account...' : 'Create admin account'}
        </button>
      </form>
    </AuthLayout>
  )
}
