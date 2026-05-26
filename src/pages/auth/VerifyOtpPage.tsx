import { useState, useRef, useEffect } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import AuthLayout from '../../components/AuthLayout'
import api from '../../lib/api'

export default function VerifyOtpPage() {
  const [digits, setDigits] = useState(['', '', '', '', '', ''])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)
  const inputRefs = useRef<(HTMLInputElement | null)[]>([])
  const navigate = useNavigate()
  const location = useLocation()
  const email = (location.state as { email?: string })?.email ?? ''

  useEffect(() => {
    inputRefs.current[0]?.focus()
  }, [])

  const handleDigit = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return
    const next = [...digits]
    next[index] = value.slice(-1)
    setDigits(next)
    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus()
    }
    if (next.every(d => d !== '') && value) {
      handleVerify(next.join(''))
    }
  }

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus()
    }
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (pasted.length === 6) {
      setDigits(pasted.split(''))
      handleVerify(pasted)
    }
  }

  const handleVerify = async (otp: string) => {
    setError('')
    setLoading(true)
    try {
      const res = await api.post('/auth/verify-otp', { email, otp })
      navigate('/reset-password', { state: { reset_token: res.data.reset_token } })
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(msg ?? 'Invalid or expired code.')
      setDigits(['', '', '', '', '', ''])
      inputRefs.current[0]?.focus()
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setResending(true)
    setError('')
    try {
      await api.post('/auth/forgot-password', { email })
      setResent(true)
      setDigits(['', '', '', '', '', ''])
      inputRefs.current[0]?.focus()
      setTimeout(() => setResent(false), 4000)
    } catch {
      setError('Could not resend. Please try again.')
    } finally {
      setResending(false)
    }
  }

  return (
    <AuthLayout
      title="Enter the code"
      subtitle={email ? `We sent a 6-digit code to ${email}` : 'Enter the 6-digit code from your email.'}
    >
      {error && <div className="auth-error">{error}</div>}
      {resent && <div className="auth-success">Code resent. Check your email.</div>}

      <div className="otp-grid" onPaste={handlePaste}>
        {digits.map((d, i) => (
          <input
            key={i}
            ref={el => { inputRefs.current[i] = el }}
            className="otp-input"
            type="text"
            inputMode="numeric"
            maxLength={1}
            value={d}
            onChange={e => handleDigit(i, e.target.value)}
            onKeyDown={e => handleKeyDown(i, e)}
            disabled={loading}
          />
        ))}
      </div>

      <button
        className="auth-btn"
        onClick={() => handleVerify(digits.join(''))}
        disabled={digits.some(d => d === '') || loading}
      >
        {loading ? 'Verifying...' : 'Verify code'}
      </button>

      <div style={{ textAlign: 'center', marginTop: '20px', display: 'flex', justifyContent: 'center', gap: '16px' }}>
        <button
          onClick={handleResend}
          disabled={resending}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          className="auth-link"
        >
          {resending ? 'Resending...' : 'Resend code'}
        </button>
        <span style={{ color: '#1E2733' }}>|</span>
        <Link to="/forgot-password" className="auth-link">Change email</Link>
      </div>
    </AuthLayout>
  )
}
