import React from 'react'

interface ErrorBoundaryState {
  hasError: boolean
  errorMessage: string
  stack: string
}

export class ErrorBoundary extends React.Component<React.PropsWithChildren, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    stack: '',
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message ?? String(error),
    }
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    // Keep logging in devtools/terminal while also showing an in-app fallback.
    console.error('[renderer] uncaught error', error, errorInfo)
    this.setState({ stack: errorInfo?.componentStack ?? '' })
  }

  private readonly handleReload = (): void => {
    window.location.reload()
  }

  override render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div style={{
        minHeight: '100vh',
        background: '#0f1115',
        color: '#e8ebf1',
        padding: 24,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, monospace',
      }}>
        <h2 style={{ marginTop: 0 }}>Renderer crashed</h2>
        <p style={{ marginBottom: 12, color: '#b6bfcd' }}>
          The app hit an uncaught runtime error. Details are below.
        </p>
        <div style={{
          background: '#1a1f2a',
          border: '1px solid #2a3242',
          borderRadius: 8,
          padding: 12,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}>
          <strong>Error:</strong> {this.state.errorMessage || 'Unknown error'}
          {this.state.stack ? `\n\n${this.state.stack}` : ''}
        </div>
        <button
          onClick={this.handleReload}
          style={{
            marginTop: 16,
            background: '#2f6feb',
            border: 'none',
            borderRadius: 6,
            color: '#fff',
            padding: '8px 12px',
            cursor: 'pointer',
          }}
        >
          Reload App
        </button>
      </div>
    )
  }
}
