import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import posthog, { canCapturePostHog } from '../lib/posthog';
import { setErrorReporterToken } from '../lib/errorReporter';
import { fetchProfile } from '../services/auth';

const AuthContext = createContext(null);

export { AuthContext };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  // Id of the user whose profile has finished loading. Until it matches the
  // signed-in user, role checks (e.g. admin) wait instead of redirecting.
  const [profileFor, setProfileFor] = useState(null);

  async function loadProfile(u) {
    if (!u) { setProfile(null); setProfileFor(null); return; }
    try {
      const p = await fetchProfile(u.id);
      setProfile(p);
      if (canCapturePostHog()) {
        posthog.identify(u.id);
      }
    } catch {
      setProfile(null);
    } finally {
      setProfileFor(u.id);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const sessionTimeout = setTimeout(() => {
      if (cancelled) return;
      // Supabase never answered — treat the session as absent so the rest of
      // the app renders instead of spinning forever on one hung request.
      setUser(null);
      setProfile(null);
      setProfileFor(null);
      setErrorReporterToken(null);
      setLoading(false);
    }, 8000);

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return;
      clearTimeout(sessionTimeout);
      setUser(session?.user ?? null);
      setErrorReporterToken(session?.access_token ?? null);
      loadProfile(session?.user ?? null).finally(() => setLoading(false));
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      setErrorReporterToken(session?.access_token ?? null);
      setUser(session?.user ?? null);
      loadProfile(session?.user ?? null);
    });

    return () => {
      cancelled = true;
      clearTimeout(sessionTimeout);
      listener.subscription.unsubscribe();
    };
  }, []);

  const isAdmin = profile?.role === 'admin';
  const profileLoading = Boolean(user) && profileFor !== user.id;

  return (
    <AuthContext.Provider value={{ user, profile, isAdmin, loading: loading || profileLoading, refreshProfile: () => loadProfile(user) }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
