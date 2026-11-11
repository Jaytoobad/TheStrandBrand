import posthog, { canCapturePostHog } from '../lib/posthog';
import { supabase } from '../lib/supabaseClient';
import { getPublicSiteUrl } from '../config/siteConfig';

export async function signUp({ email, password, firstName, lastName, phone }) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { first_name: firstName, last_name: lastName, phone },
      // A profiles row is created automatically by a database trigger — see
      // supabase/migrations/0001_init.sql (handle_new_user).
    },
  });
  if (error) throw error;
  return data;
}

export async function signIn({ email, password }) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  if (canCapturePostHog()) {
    try { posthog.reset(); } catch { /* ignore */ }
  }
}

export async function requestPasswordReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${getPublicSiteUrl()}/reset-password`,
  });
  if (error) throw error;
}

export async function updatePassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function fetchProfile(userId) {
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Profile fetch timed out')), 8000)
  );
  const query = supabase.from('profiles').select('*').eq('id', userId).single();
  const result = await Promise.race([query, timeout]);
  if (result.error) throw result.error;
  return result.data;
}

export async function updateProfile(userId, updates) {
  const { data, error } = await supabase.from('profiles').update(updates).eq('id', userId).select().single();
  if (error) throw error;
  return data;
}
