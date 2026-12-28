import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Something went wrong.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-[#171717] text-zinc-900 dark:text-zinc-100 p-6">
          <div className="max-w-md w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#212121] p-6 space-y-4">
            <h1 className="text-lg font-semibold font-display">Connection interrupted</h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              We hit an unexpected issue syncing your session. Reload to pick up right where you left off.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-sm font-medium hover:opacity-90 transition-opacity"
            >
              Reload Rimi AI
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
