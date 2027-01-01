import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('[ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 24, textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
          <h1 style={{ fontSize: 18, fontWeight: 800 }}>Something went wrong</h1>
          <p style={{ fontSize: 13, opacity: 0.75 }}>
            The app hit an unexpected error. Reloading usually fixes it — your account and data are safe.
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 12,
              padding: '10px 18px',
              borderRadius: 12,
              border: 'none',
              background: '#f59e0b',
              color: '#0f172a',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Reload Crafted
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
