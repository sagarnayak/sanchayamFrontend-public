import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import AuthLayout from '../../components/AuthLayout'
import api from '../../lib/api'

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const { reset_token } = (location.state ?? {}) as { reset_token?: string }

  if (!reset_token) {
    return (
      <AuthLayout title="Invalid request" subtitle="">
        <div className="auth-error">No reset token found. Please start the forgot password process again.</div>
        <div style={{ textAlign: 'center', marginTop: '20px' }}>
          <Link to="/forgot-password" className="auth-link">Forgot password</Link>
        </div>
      </AuthLayout>
    )
  }

  const validate = () => {
    if (password.length < 8) return 'Password must be at least 8 characters.'
    if (password !== confirm) return 'Passwords do not match.'
    return ''
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const msg = validate()
    if (msg) { setError(msg); return }
    setError('')
    setLoading(true)
    try {
      await api.post('/auth/reset-password', { reset_token, password })
      navigate('/login', { state: { message: 'Password reset successfully. Sign in with your new password.' } })
    } catch (err: unknown) {
      const apiMsg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(apiMsg ?? 'Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  const strength = password.length === 0 ? 0 : password.length < 8 ? 1 : password.length < 12 ? 2 : 3
  const strengthColors = ['#1E2733', '#E05555', '#C9973A', '#3CB371']
  const strengthLabels = ['', 'Weak', 'Good', 'Strong']

  return (
    <AuthLayout title="Set new password" subtitle="Choose a strong password for your account.">
      <form onSubmit={handleSubmit}>
        {error && <div className="auth-error">{error}</div>}

        <div className="auth-field">
          <label className="auth-label">New password</label>
          <div style={{ position: 'relative' }}>
            <input
              className="auth-input"
              type={showPassword ? 'text' : 'password'}
              placeholder="At least 8 characters"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              autoFocus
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

          {password.length > 0 && (
            <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ display: 'flex', gap: '4px', flex: 1 }}>
                {[1, 2, 3].map(i => (
                  <div key={i} style={{
                    flex: 1, height: '3px', borderRadius: '2px',
                    background: i <= strength ? strengthColors[strength] : '#1E2733',
                    transition: 'background 0.2s',
                  }} />
                ))}
              </div>
              <span style={{ fontSize: '11px', color: strengthColors[strength] }}>{strengthLabels[strength]}</span>
            </div>
          )}
        </div>

        <div className="auth-field">
          <label className="auth-label">Confirm password</label>
          <input
            className="auth-input"
            type={showPassword ? 'text' : 'password'}
            placeholder="Repeat your password"
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            required
          />
        </div>

        <button className="auth-btn" type="submit" disabled={loading}>
          {loading ? 'Saving...' : 'Reset password'}
        </button>

        <div style={{ textAlign: 'center', marginTop: '20px' }}>
          <Link to="/login" className="auth-link">Back to sign in</Link>
        </div>
      </form>
    </AuthLayout>
  )
}
