import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { db, invalidConfig } from '../lib/backend';
import { getPreferredGuestOrRegionalUnit } from '../lib/distancePreference';
import { isRouteDetailRoute, isSearchRoute } from '../lib/explore';
import { isHomeRoute } from '../lib/homeScope';
import { isLeaderboardsRoute } from '../lib/leaderboardScope';
import { isPersonalScopedRoute } from '../lib/personalScope';
import { checked, loadMinimalState, loadState } from '../lib/repository';
import type { AppState } from '../types';

export type SessionScope = 'minimal' | 'full';

export interface SessionInit {
  state: AppState;
  scope: SessionScope;
  user: User | null;
}

export function Account() {
  const [signup, setSignup] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  return <form className="panel" style={{ display: 'grid', gap: 12 }} onSubmit={async e => {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const email = String(fields.get('email')).trim(), password = String(fields.get('password'));
    setPending(true);
    try {
      const { error } = signup
        ? await db!.auth.signUp({ email, password, options: { data: { username: String(fields.get('username')).trim() } } })
        : await db!.auth.signInWithPassword({ email, password });
      setMessage(error?.message ?? (signup ? 'Check your email to confirm your account.' : 'Signing in…'));
    } catch { setMessage('Unable to connect. Try again.'); }
    finally { setPending(false); }
  }}>
    <h1 className="panel-title">{signup ? 'Create account' : 'Sign in to RocketMoto'}</h1>
    {signup && <label className="field">Username<input name="username" required maxLength={40} pattern=".*\S.*" /></label>}
    <label className="field">Email<input type="email" name="email" autoComplete="email" required /></label>
    <label className="field">Password<input type="password" name="password" autoComplete={signup ? 'new-password' : 'current-password'} required /></label>
    {message && <p role="status">{message}</p>}
    <button disabled={pending} className="btn btn-primary">{signup ? 'Register' : 'Sign in'}</button>
    <button type="button" className="btn btn-ghost" onClick={() => { setSignup(!signup); setMessage('') }}>{signup ? 'Already registered? Sign in' : 'Create account'}</button>
  </form>;
}

export function Session({ children }: { children: (session?: SessionInit) => ReactNode }) {
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [sessionInit, setSessionInit] = useState<SessionInit>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!db) return;
    let previous: string | null | undefined;
    const { data } = db.auth.onAuthStateChange((_, session) => {
      const id = session?.user.id ?? null;
      if (id === previous) return;
      previous = id;
      setSessionInit(undefined);
      setError('');
      setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!db || user === undefined) return;
    let current = true;
    const scope: SessionScope =
      isSearchRoute(pathnameRef.current) ||
      isRouteDetailRoute(pathnameRef.current) ||
      isHomeRoute(pathnameRef.current) ||
      isPersonalScopedRoute(pathnameRef.current) ||
      isLeaderboardsRoute(pathnameRef.current)
        ? 'minimal'
        : 'full';
    setError('');
    const loader = scope === 'minimal' ? loadMinimalState(db, user) : loadState(db, user);
    loader
      .then(state => { if (current) setSessionInit({ state, scope, user }) })
      .catch(e => { if (current) setError(e.message || 'Connection failed') });
    return () => { current = false };
  }, [user, retry]);
  if (invalidConfig) return <p role="alert">Set both RocketMoto Supabase environment variables before starting the app.</p>;
  if (!db) return children();
  if (sessionInit) return children(sessionInit);
  return <main className="container section"><div className="panel">
    {!error ? 'Loading rides…' : <>
      {error === 'Profile missing' && user ? <form className="field" onSubmit={async e => {
        e.preventDefault();
        const username = String(new FormData(e.currentTarget).get('username')).trim();
        try {
          await checked(
            db!.from('users').insert({
              id: user.id,
              username,
              distance_unit: getPreferredGuestOrRegionalUnit(),
            }),
          );
          setRetry(n => n + 1);
        } catch { window.alert('Unable to create profile. Check the username and account permissions.'); }
      }}>
        <label>Confirm your rider name <input name="username" defaultValue={user.user_metadata.username ?? ''} required maxLength={40} pattern=".*\S.*" /></label>
        <button className="btn btn-primary">Finish profile</button>
      </form> : <p role="alert">Could not load RocketMoto. {error}</p>}
      <button className="btn" onClick={() => setRetry(n => n + 1)}>Retry</button>
      {user && <button className="btn" onClick={() => db!.auth.signOut()}>Sign out</button>}
    </>}
  </div></main>;
}
