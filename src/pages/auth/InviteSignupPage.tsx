import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import AuthLayout from '../../components/AuthLayout'
import api from '../../lib/api'
import { useAuth } from '../../context/AuthContext'

export default function InviteSignupPage() {
  const { token } = useParams()
  const navigate = useNavigate()
  const { login } = useAuth()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [baseCurrency, setBaseCurrency] = useState('INR')
  const [loading, setLoading] = useState(false)
  const [validating, setValidating] = useState(true)
  const [tokenError, setTokenError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.get(`/auth/invite/${token}`).then(res => {
      if (res.data.email) setEmail(res.data.email)
    }).catch(err => {
      const msg = err?.response?.data?.error
      setTokenError(msg ?? 'This invite link has expired or already been used.')
    }).finally(() => {
      setValidating(false)
    })
  }, [token])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return }
    setError('')
    setLoading(true)
    try {
      const res = await api.post('/auth/signup', { token, name, email, password, base_currency: baseCurrency })
      await login(res.data.access_token)
      navigate('/dashboard', { replace: true })
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(msg ?? 'Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  if (validating) {
    return (
      <AuthLayout title="Checking invite..." subtitle="Validating your invite link.">
        <div style={{ textAlign: 'center', padding: '20px 0', color: '#8A8F9E', fontSize: '14px' }}>
          Please wait...
        </div>
      </AuthLayout>
    )
  }

  if (tokenError) {
    return (
      <AuthLayout title="Invalid invite" subtitle="This invite link could not be verified.">
        <div className="auth-error" style={{ marginBottom: '0' }}>{tokenError}</div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Create your account" subtitle="You've been invited to Sanchayam. Set up your account below.">
      <form onSubmit={handleSubmit}>
        {error && <div className="auth-error">{error}</div>}

        <div className="auth-field">
          <label className="auth-label">Full name</label>
          <input
            className="auth-input"
            type="text"
            placeholder="Your name"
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
                position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', cursor: 'pointer', color: '#8A8F9E',
                fontSize: '13px', padding: '4px', fontFamily: 'inherit',
              }}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <div className="auth-field">
          <label className="auth-label">Base currency</label>
          <select
            className="auth-input"
            value={baseCurrency}
            onChange={e => setBaseCurrency(e.target.value)}
            style={{ cursor: 'pointer' }}
          >
            <option value="INR">INR - Indian Rupee</option>
            <option value="USD">USD - US Dollar</option>
            <option value="EUR">EUR - Euro</option>
            <option value="GBP">GBP - British Pound</option>
            <option value="AED">AED - UAE Dirham</option>
            <option value="SGD">SGD - Singapore Dollar</option>
          </select>
          <p style={{ fontSize: '12px', color: '#4A4F5E', marginTop: '6px' }}>
            All portfolio values will be displayed in this currency.
          </p>
        </div>

        <button className="auth-btn" type="submit" disabled={loading}>
          {loading ? 'Creating account...' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  )
}
