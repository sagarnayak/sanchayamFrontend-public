import NavBar from './NavBar'

interface AuthLayoutProps {
  children: React.ReactNode
  title: string
  subtitle?: string
}

export default function AuthLayout({ children, title, subtitle }: AuthLayoutProps) {
  return (
    <div style={styles.page}>
      <style>{css}</style>

      <NavBar />

      <div style={styles.center}>
        <div className="auth-card">
          <div style={styles.cardHeader}>
            <h1 style={styles.title}>{title}</h1>
            {subtitle && <p style={styles.subtitle}>{subtitle}</p>}
          </div>
          {children}
        </div>
      </div>

      <div style={styles.bottom}>
        <span style={styles.footerText}>Private. Invite-only.</span>
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    backgroundColor: '#0D1117',
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    fontFamily: "'Inter', 'Helvetica Neue', Arial, sans-serif",
    color: '#F4F4F0',
  },
  center: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px 20px',
  },
  cardHeader: {
    marginBottom: '28px',
  },
  title: {
    fontSize: '24px',
    fontWeight: 600,
    letterSpacing: '-0.3px',
    marginBottom: '6px',
  },
  subtitle: {
    fontSize: '14px',
    color: '#8A8F9E',
    lineHeight: 1.6,
    margin: 0,
  },
  bottom: {
    padding: '20px 32px',
    borderTop: '1px solid #1E2733',
    textAlign: 'center',
  },
  footerText: {
    fontSize: '12px',
    color: '#4A4F5E',
  },
}

const css = `
  .auth-card {
    background: #161C26;
    border: 1px solid #1E2733;
    border-radius: 16px;
    padding: 40px;
    width: 100%;
    max-width: 420px;
  }

  .auth-field {
    margin-bottom: 18px;
  }

  .auth-label {
    display: block;
    font-size: 13px;
    font-weight: 500;
    color: #8A8F9E;
    margin-bottom: 8px;
    letter-spacing: 0.2px;
  }

  .auth-input {
    width: 100%;
    padding: 12px 14px;
    background: #0D1117;
    border: 1px solid #1E2733;
    border-radius: 8px;
    color: #F4F4F0;
    font-size: 15px;
    font-family: inherit;
    outline: none;
    transition: border-color 0.2s;
    box-sizing: border-box;
    min-height: 44px;
  }

  .auth-input:focus {
    border-color: #C9973A;
  }

  .auth-input::placeholder {
    color: #4A4F5E;
  }

  .auth-btn {
    width: 100%;
    padding: 13px;
    background: #C9973A;
    color: #0D1117;
    border: none;
    border-radius: 8px;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    min-height: 44px;
    transition: background 0.2s;
    margin-top: 8px;
  }

  .auth-btn:hover {
    background: #E8B84B;
  }

  .auth-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .auth-link {
    color: #C9973A;
    text-decoration: none;
    font-size: 13px;
  }

  .auth-link:hover {
    text-decoration: underline;
  }

  .auth-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 20px 0;
    color: #4A4F5E;
    font-size: 12px;
  }

  .auth-divider::before,
  .auth-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: #1E2733;
  }

  .auth-error {
    background: rgba(224, 85, 85, 0.1);
    border: 1px solid rgba(224, 85, 85, 0.3);
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 13px;
    color: #E05555;
    margin-bottom: 16px;
  }

  .auth-success {
    background: rgba(60, 179, 113, 0.1);
    border: 1px solid rgba(60, 179, 113, 0.3);
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 13px;
    color: #3CB371;
    margin-bottom: 16px;
  }

  .otp-grid {
    display: flex;
    gap: 10px;
    justify-content: center;
    margin: 24px 0;
  }

  .otp-input {
    width: 48px;
    height: 56px;
    text-align: center;
    font-size: 22px;
    font-weight: 600;
    background: #0D1117;
    border: 1px solid #1E2733;
    border-radius: 8px;
    color: #F4F4F0;
    font-family: inherit;
    outline: none;
    transition: border-color 0.2s;
    caret-color: #C9973A;
  }

  .otp-input:focus {
    border-color: #C9973A;
  }

  @media (max-width: 768px) {
    .auth-card {
      padding: 28px 20px;
    }
    .otp-input {
      width: 40px;
      height: 48px;
      font-size: 18px;
    }
  }
`
