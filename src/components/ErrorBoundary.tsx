import React from 'react';
import { RotateCw, TriangleAlert } from 'lucide-react';
import './account/account.css';

interface Props {
  children: React.ReactNode;
  /** 'app': the whole of LiferOS. 'wing': one wing, so the sidebar and toolbar keep working. */
  scope?: 'app' | 'wing';
  /** What stopped, in the message ("The Academy", "CRM"). */
  name?: string;
}

interface State {
  error: Error | null;
}

/** A newer LiferOS replaced the files this open page was still loading (after a deploy). */
const isStaleCode = (error: Error) => /dynamically imported module|Importing a module script failed/i.test(error.message);

/**
 * Catches a screen that fails while it's being drawn, so LiferOS says what
 * happened and offers a way back instead of leaving an empty black window.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error(`[LiferOS] ${this.props.name ?? 'a screen'} stopped:`, error, info.componentStack);
  }

  private retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const wing = this.props.scope === 'wing';
    const stale = isStaleCode(error);
    const title = stale
      ? 'LiferOS was updated'
      : wing
        ? `${this.props.name ?? 'This wing'} stopped working`
        : 'LiferOS couldn’t open this screen';
    const lead = stale
      ? 'A newer version arrived while this page was open. Reload to carry on with it.'
      : wing
        ? 'The rest of LiferOS still works. Try again, or reload if it keeps happening.'
        : 'Something went wrong while drawing it. Reloading usually fixes this.';

    const card = (
      <section className="account-card error-card" role="alert" aria-labelledby="error-title">
        <div className="account-brand">
          <span className="error-card__icon" aria-hidden="true">
            <TriangleAlert size={16} strokeWidth={2.2} />
          </span>
          <h1 id="error-title" className="t-headline error-card__title">
            {title}
          </h1>
        </div>
        <p className="account-lead error-card__lead">{lead}</p>
        <div className="error-card__actions">
          <button type="button" className="btn-modern-primary account-submit" onClick={() => window.location.reload()}>
            <RotateCw size={14} />
            Reload LiferOS
          </button>
          {!stale && (
            <button type="button" className="btn-modern-secondary account-submit" onClick={this.retry}>
              Try again
            </button>
          )}
        </div>
        <details className="error-card__details">
          <summary>What went wrong</summary>
          <pre>{error.message || String(error)}</pre>
        </details>
      </section>
    );

    return wing ? <div className="error-wing">{card}</div> : <main className="account-screen">{card}</main>;
  }
}
