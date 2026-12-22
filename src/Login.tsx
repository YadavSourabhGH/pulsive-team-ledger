import { useState } from 'react';
import { api, ApiError } from './api';
import type { Me } from './types';

const REVIEWERS = [
  { label: 'Step in as Aarav', sub: 'Admin, everything on', email: 'aarav@pulsive.app', password: 'admin-2026' },
  { label: 'Step in as Neha', sub: 'Add, edit own, complete own', email: 'neha@pulsive.app', password: 'member-2026' },
];

export default function Login({ onSignedIn }: { onSignedIn: (me: Me) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  async function signIn(nextEmail: string, nextPassword: string, key: string) {
    setError(null);
    setPending(key);
    try {
      const result = await api.login(nextEmail, nextPassword);
      onSignedIn(result.me);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the server.');
      setPending(null);
    }
  }

  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-brand">
          <span className="brand-dot" aria-hidden="true">P</span>
          <span className="brand-name">Pulsive Team Ledger</span>
        </div>

        <h1 className="gate-title">Everyone&rsquo;s work, in one place</h1>
        <p className="gate-lede">
          Sign in to see the team&rsquo;s list. What you can change is set per person by an admin.
        </p>

        <form
          className="gate-form"
          onSubmit={(event) => {
            event.preventDefault();
            void signIn(email.trim(), password, 'form');
          }}
        >
          <label className="field">
            <span className="field-label">Email</span>
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@pulsive.app"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your password"
              required
            />
          </label>

          {error ? <p className="gate-error" role="alert">{error}</p> : null}

          <button className="btn-primary" type="submit" disabled={pending !== null}>
            {pending === 'form' ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="gate-reviewer">
          <div className="gate-reviewer-head">
            <span className="label">Reviewer access</span>
            <p>Two accounts with different switches. Step in as either.</p>
          </div>
          <div className="gate-reviewer-buttons">
            {REVIEWERS.map((reviewer) => (
              <button
                key={reviewer.email}
                type="button"
                className="btn-ghost"
                disabled={pending !== null}
                onClick={() => void signIn(reviewer.email, reviewer.password, reviewer.email)}
              >
                <span className="btn-ghost-main">
                  {pending === reviewer.email ? 'Signing in…' : reviewer.label}
                </span>
                <span className="btn-ghost-sub">{reviewer.sub}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
