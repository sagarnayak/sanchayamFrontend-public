import { Component } from 'react'
import type { ReactNode } from 'react'

interface Props {
  children: ReactNode
  label?: string
}

interface State {
  hasError: boolean
  message: string
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(err: unknown): State {
    const message = err instanceof Error ? err.message : String(err)
    return { hasError: true, message }
  }

  componentDidCatch(err: unknown, info: { componentStack?: string }) {
    console.error('[ErrorBoundary]', this.props.label ?? '', err, info.componentStack)
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' })
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        minHeight: '60vh', gap: '1rem', padding: '2rem', textAlign: 'center',
      }}>
        <div style={{ fontSize: '2rem' }}>⚠</div>
        <div style={{ color: '#C9973A', fontWeight: 600, fontSize: '1.1rem' }}>
          {this.props.label ? `${this.props.label} failed to load` : 'Something went wrong'}
        </div>
        {this.state.message && (
          <div style={{ color: '#6B7A90', fontSize: '0.85rem', maxWidth: '480px' }}>
            {this.state.message}
          </div>
        )}
        <button
          onClick={this.handleRetry}
          style={{
            marginTop: '0.5rem', padding: '0.5rem 1.25rem', borderRadius: '6px',
            border: '1px solid #C9973A', background: 'transparent',
            color: '#C9973A', cursor: 'pointer', fontSize: '0.9rem',
          }}
        >
          Try again
        </button>
      </div>
    )
  }
}
